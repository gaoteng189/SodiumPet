#!/usr/bin/env bash
# 在 VPS 上安装/升级 SodiumPet 更新服务器。需在解压后的同一目录执行：
#   SP_UPDATE_PASSWORD='<密码>' SP_PUBLIC_BASE='http://<ip>:38733' bash install.sh
set -euo pipefail

APP_USER="sodiumpet-update"
APP_DIR="/opt/sodiumpet-updater"
ETC_DIR="/etc/sodiumpet-updater"
DATA_DIR="/var/lib/sodiumpet-updater"
UNIT="/etc/systemd/system/sodiumpet-updater.service"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -z "${SP_UPDATE_PASSWORD:-}" ]]; then
  echo "SP_UPDATE_PASSWORD 未设置" >&2
  exit 1
fi
PUBLIC_BASE="${SP_PUBLIC_BASE:-http://$(hostname -I | awk '{print $1}'):38733}"
PORT="${SP_UPDATE_PORT:-38733}"

if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
fi

install -d -m 0755 "$APP_DIR" "$ETC_DIR"
install -d -m 0750 -o "$APP_USER" -g "$APP_USER" "$DATA_DIR"
install -m 0644 "$SRC_DIR/server.py" "$APP_DIR/server.py"
install -m 0644 "$SRC_DIR/homepage.py" "$APP_DIR/homepage.py"
install -d -m 0755 "$APP_DIR/assets"
if compgen -G "$SRC_DIR/assets/*" >/dev/null; then
  install -m 0644 "$SRC_DIR"/assets/* "$APP_DIR/assets/"
fi
install -m 0644 "$SRC_DIR/sodiumpet-updater.service" "$UNIT"

if [[ ! -f "$ETC_DIR/config.json" ]]; then
  umask 077
  cat >"$ETC_DIR/config.json" <<EOF
{
  "host": "0.0.0.0",
  "port": $PORT,
  "password": "$SP_UPDATE_PASSWORD",
  "requireToken": true,
  "dataDir": "$DATA_DIR",
  "publicBase": "$PUBLIC_BASE",
  "maxUploadBytes": 268435456,
  "maxAttempts": 10,
  "blockSeconds": 300
}
EOF
  chown "root:$APP_USER" "$ETC_DIR/config.json"
  chmod 0640 "$ETC_DIR/config.json"
  echo "已写入 $ETC_DIR/config.json"
else
  echo "$ETC_DIR/config.json 已存在，保留原配置（密码不变）"
fi

systemctl daemon-reload
systemctl enable sodiumpet-updater.service >/dev/null
systemctl restart sodiumpet-updater.service
sleep 1
systemctl --no-pager --lines=5 status sodiumpet-updater.service || true
curl -fsS "http://127.0.0.1:$PORT/health" && echo

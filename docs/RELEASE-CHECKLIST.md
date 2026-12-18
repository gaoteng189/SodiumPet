# 发版检查清单（给自己看的）

发版时照着走，别凭记忆。详细命令见 [README「发布流程」](../README.md#发布流程维护者)。

## 一、改版本号（三处，缺一处就会不一致）

| 文件 | 改什么 |
| --- | --- |
| `package.json` | `version` |
| `package-lock.json` | `version` 与 `packages[""].version` 共两处 |
| `android/app/build.gradle.kts` | `versionName`，`versionCode` **必须递增**（否则装不上旧版本之上） |

## 二、写发版说明

新建 `docs/RELEASE-v<版本>.md`，同时往 `docs/CHANGELOG.md` 顶部加一条。

- 应用内更新只取这份文档的开头 **600 字**，所以最重要的内容放最前面
- **表格会被丢掉**（手表对话框里显示不了），要点写成普通列表
- 「安装」「已知限制」两节之后的内容不会进应用内说明

## 三、本地验证（可选但建议）

```powershell
npm run android:apk:release          # 需要 CUBISM_JAVA_SDK + CUBISM_LEGACY_SDK
node scripts/collect-android-apks.mjs <版本>   # 校验 ABI 与渲染器，复制到 release/
```

三个包必须是同一张 `CN=SodiumPet` 证书，否则老版本无法覆盖安装。

## 四、打 tag 交给 CI

```powershell
git tag -a v<版本> -m "..." && git push origin main v<版本>
```

CI 在 tag 上会依次做：签名构建三个包 → 上传 artifact → 挂到 Release → 发布更新清单 + 传 123。

## 五、CI 之后必须核对

1. **所有步骤都是 success，没有 skipped**——曾经因为 secrets 缺失，`Attach APKs to release` 和
   `Publish to update server` 双双 skipped，整条流水线仍显示绿色，但 Release 根本没建出来
2. Release 有 3 个资产：`-android-armv7.apk`、`-android-armv8.apk`、`-android-universal.apk`
3. 清单里 `versionName` / `versionCode` / `sha256` / `size` 与 Release 资产一致
4. 直链是 `https://<uid>.cdn.123clouddisk.com/...`，不是 VPS 镜像地址——
   若直链退化成镜像，说明 123 那步出问题了

## 六、踩过的坑

- **secrets 缺失时 CI 不会失败，只会静默跳过发版步骤**。七个都要在：
  `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、
  `ANDROID_KEY_PASSWORD`、`UPDATE_TOKEN`、`PAN123_CLIENT_ID`、`PAN123_CLIENT_SECRET`
- **123 云盘同目录不允许重名**。脚本现在会先查同名文件：内容相同就复用，不同就自动把旧包移进
  回收站再传（以前要求手动加 `--replace`，CI 里没加就会退化成只发镜像）。想保留旧文件直接报错用 `--keep-existing`
- **CI 重跑同一版本号**会重新构建，APK 字节与上次不同（时间戳），所以一定会走「替换」分支
- **123 提示「您已被封禁，暂时无法开通直链空间」**：只是账号被限制再开通新的直链空间，
  已经开通过的 `sodiumpet` 目录照常能上传并取稳定直链。脚本遇到开通失败会继续上传并尝试取直链；
  判断有没有退化只看清单里的 `url` 是不是 `cdn.123clouddisk.com` 直链。若真退化成镜像，
  本地用本次 Release 的 Universal 包重跑 `npm run update:publish -- --apk <文件> --123 --verify-full` 即可
- 应用内更新统一下载 Universal 包；armv7 / armv8 是给手动下载用的
- 更新口令与 123 凭据在本机 `android/local.properties`（已 gitignore），
  所以本地跑 `npm run update:publish` 不用再设环境变量

## 七、兜底命令

CI 签名失败或要补传时：

```powershell
node scripts/publish-release.mjs v<版本>                          # 建/更新 Release 并上传 release/ 里的三个包
npm run update:publish -- --apk release\SodiumPet-<版本>-android-universal.apk --123 --verify-full
```

## 八、发版后

把 Universal 包同步到 123 云盘目录 <https://yun.123pan.cn/?homeFilePath=44846618>（更新服务取直链用）。
面向用户的分享页是 <https://1820211945.share.123pan.cn/123pan/ofYojv-0rEZh>，页面上只放这个分享页链接，
不要暴露存储目录的直链。

"""主站渲染的回归测试：`python -m unittest discover -s server -p "test_*.py"`"""

from __future__ import annotations

import unittest

import homepage


LATEST = {
    "versionName": "0.4.3",
    "versionCode": 9,
    "size": 10857133,
    "file": "SodiumPet-0.4.3-android.apk",
    "sha256": "557b71f7c96015171b777b354aef8bb31a74ad0f37720c44b5953ea8f91671bf",
    "publishedAt": "2026-12-05T10:27:46Z",
    "notes": "新增在线更新\n【新增】\n- 下载后按 sha256 校验\n- 弹窗改自绘",
    "url": "https://cdn.example.com/SodiumPet-0.4.3-android.apk",
    "mandatory": False,
}


def render(latest=LATEST, history=None, files=None, has_file=True, site=None, base="http://pet.test"):
    return homepage.render_page(
        site or {},
        latest,
        [LATEST] if history is None else history,
        [{"name": "SodiumPet-0.4.3-android.apk", "size": 10857133}] if files is None else files,
        base,
        (lambda name: has_file),
        "sodiumpet-updater",
        "1.1.0",
    )


class FormatTest(unittest.TestCase):
    def test_size(self):
        self.assertEqual(homepage.format_size(10857133), "10.4 MB")
        self.assertEqual(homepage.format_size(512), "512 B")
        self.assertEqual(homepage.format_size(0), "—")
        self.assertEqual(homepage.format_size(None), "—")

    def test_time_is_utc_plus_8(self):
        self.assertEqual(homepage.format_time("2026-12-05T10:27:46Z"), "2026-12-05 18:27")
        self.assertEqual(homepage.format_time(""), "—")
        self.assertEqual(homepage.format_time("不是时间"), "不是时间")


class DownloadTest(unittest.TestCase):
    def test_prefers_mirror_when_file_exists(self):
        self.assertEqual(
            homepage.download_of(LATEST, "http://pet.test", lambda name: True),
            "http://pet.test/dl/SodiumPet-0.4.3-android.apk",
        )

    def test_missing_file_yields_no_link(self):
        # 清单里的 url 是更新用的存储直链，页面上不暴露它
        self.assertEqual(homepage.download_of(LATEST, "http://pet.test", lambda name: False), "")

    def test_filename_is_quoted(self):
        entry = dict(LATEST, file="含 空格.apk")
        self.assertEqual(
            homepage.download_of(entry, "http://pet.test", lambda name: True),
            "http://pet.test/dl/%E5%90%AB%20%E7%A9%BA%E6%A0%BC.apk",
        )


class HistoryTest(unittest.TestCase):
    def test_same_version_is_merged(self):
        entries = [dict(LATEST), dict(LATEST, size=1), {"versionName": "0.4.2", "versionCode": 8}]
        merged = homepage.dedupe_history(entries)
        self.assertEqual([item["versionName"] for item in merged], ["0.4.3", "0.4.2"])

    def test_limit_applies(self):
        entries = [{"versionName": f"0.4.{i}", "versionCode": i} for i in range(20)]
        self.assertEqual(len(homepage.dedupe_history(entries, 3)), 3)

    def test_missing_file_is_reported(self):
        page = render(history=[{"versionName": "0.4.1", "versionCode": 7}], has_file=False)
        self.assertIn("文件已清理", page)


class RenderTest(unittest.TestCase):
    def test_download_button_and_version(self):
        page = render()
        self.assertIn("下载 v0.4.3", page)
        self.assertIn("10.4 MB · APK", page)
        self.assertIn("http://pet.test/dl/SodiumPet-0.4.3-android.apk", page)

    def test_backup_button_goes_to_share_page_not_direct_link(self):
        page = render(site={"panUrl": "https://share.test/abc"})
        self.assertIn('href="https://share.test/abc"', page)
        self.assertNotIn("cdn.example.com", page)

    def test_direct_link_never_appears_on_page(self):
        page = render()
        self.assertNotIn("cdn.example.com", page)
        self.assertIn("123 云盘", page)

    def test_falls_back_to_share_page_when_mirror_missing(self):
        page = render(site={"panUrl": "https://share.test/abc"}, has_file=False)
        self.assertIn("去 123 云盘下载 v0.4.3", page)
        self.assertNotIn("cdn.example.com", page)

    def test_mandatory_tag(self):
        self.assertIn("强制更新", render(latest=dict(LATEST, mandatory=True)))
        self.assertNotIn("强制更新", render())

    def test_notes_become_list_and_details(self):
        page = render()
        self.assertIn("<li>下载后按 sha256 校验</li>", page)
        self.assertIn('class="notes-head"', page)
        self.assertIn("<details", page)

    def test_empty_state(self):
        page = render(latest=None, history=[], files=[])
        self.assertIn("还没有发布版本", page)
        self.assertNotIn("下载 v", page)

    def test_site_config_overrides_defaults(self):
        page = render(site={"name": "测试站", "repoUrl": "https://example.com/repo"})
        self.assertIn("测试站", page)
        self.assertIn("https://example.com/repo", page)

    def test_html_is_escaped(self):
        page = render(
            latest=dict(LATEST, versionName="<script>alert(1)</script>", notes='<img src=x onerror="alert(1)">')
        )
        self.assertNotIn("<script>alert(1)</script>", page)
        self.assertNotIn('<img src=x onerror="alert(1)">', page)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", page)

    def test_quote_in_version_does_not_break_attribute(self):
        page = render(site={"name": '" onmouseover="alert(1)'})
        self.assertNotIn('onmouseover="alert(1)"', page)


class AssetTest(unittest.TestCase):
    def test_hero_and_icon_render_when_assets_exist(self):
        page = homepage.render_page({}, LATEST, [LATEST], [], "http://pet.test", lambda name: True,
                                    "s", "1.2.0", lambda name: True)
        self.assertIn('src="/assets/xiaona-hero.webp"', page)
        self.assertIn('src="/assets/icon.webp"', page)

    def test_missing_assets_fall_back_without_broken_images(self):
        page = homepage.render_page({}, LATEST, [LATEST], [], "http://pet.test", lambda name: True,
                                    "s", "1.2.0", lambda name: False)
        self.assertNotIn("/assets/", page)
        self.assertIn('class="mark"', page)
        self.assertIn("下载 v0.4.3", page)

    def test_hero_image_is_transparent_webp_with_dimensions(self):
        page = render()
        self.assertIn('width="560" height="560"', page)
        self.assertIn('alt="小钠的贴纸形象', page)


class TlsTest(unittest.TestCase):
    def test_disabled_without_paths(self):
        import server

        self.assertIsNone(server.build_ssl_context({}))
        self.assertIsNone(server.build_ssl_context({"tlsCert": "/nope/a.pem", "tlsKey": ""}))

    def test_missing_files_do_not_crash(self):
        import server

        self.assertIsNone(
            server.build_ssl_context({"tlsCert": "/nope/a.pem", "tlsKey": "/nope/b.pem"})
        )


class ThemeTest(unittest.TestCase):
    def test_default_theme_is_light(self):
        page = render()
        self.assertIn('<html lang="zh-CN">', page)
        self.assertIn('content="light dark"', page)
        self.assertIn("--bg:#f5f7fb", homepage.CSS)

    def test_toggle_button_present_and_hidden_by_default(self):
        page = render()
        self.assertIn('id="theme-toggle"', page)
        self.assertIn("aria-pressed=\"false\"", page)
        self.assertIn("hidden", page)
        self.assertIn("class=\"icon-sun\"", page)
        self.assertIn("class=\"icon-moon\"", page)

    def test_script_uses_nonce_when_given(self):
        page = homepage.render_page({}, LATEST, [LATEST], [], "http://pet.test", lambda n: True,
                                    "s", "1.3.0", lambda n: True, "abc123")
        self.assertIn('<script nonce="abc123">', page)
        self.assertIn("sodiumpet-theme", page)

    def test_script_is_plain_without_nonce(self):
        self.assertIn("<script>", render())

    def test_light_tokens_are_default_and_night_override_exists(self):
        self.assertIn("--bg:#f5f7fb", homepage.CSS)
        self.assertIn('[data-theme="night"]', homepage.CSS)
        self.assertIn("prefers-reduced-motion", homepage.CSS)


if __name__ == "__main__":
    unittest.main()

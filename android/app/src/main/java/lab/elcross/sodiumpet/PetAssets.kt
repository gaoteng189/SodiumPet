package lab.elcross.sodiumpet

import android.content.Context
import android.webkit.MimeTypeMap
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream

/**
 * Web 资源映射：页面从 https://appassets.androidplatform.net/assets/web/ 加载，
 * APK 里的 skins / lib / stickers 与私有目录里的 skins / photos / 用户数据都走同源路径，
 * 这样渲染层不需要判断平台就能直接取资源。
 */
object PetAssets {
    const val HOST = "https://appassets.androidplatform.net"

    fun home(context: Context): File = File(context.filesDir, "pet").apply { mkdirs() }

    fun assetLoader(context: Context): WebViewAssetLoader {
        val home = home(context)
        return WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
            .addPathHandler("/skins/", dirHandler(File(home, "skins"), "skins"))
            .addPathHandler("/lib/", dirHandler(null, "lib"))
            .addPathHandler("/stickers/", dirHandler(null, "stickers"))
            .addPathHandler("/photos/", dirHandler(File(home, "photos"), null))
            .addPathHandler("/userdata/", dirHandler(home, null))
            .build()
    }

    /** userDir 优先，找不到再回落到 APK assets 里的同名目录 */
    private fun dirHandler(userDir: File?, assetDir: String?): WebViewAssetLoader.PathHandler =
        object : WebViewAssetLoader.PathHandler {
            override fun handle(path: String): WebResourceResponse? {
                val rel = path.trimStart('/')
                if (rel.isEmpty() || rel.contains("..")) return null
                val name = rel.substringAfterLast('/')
                if (!isAllowedExt(name)) return notFound()
                val file = userDir?.let { File(it, rel) }
                if (file != null && file.isFile) {
                    return WebResourceResponse(mimeOf(name), null, 200, "OK", NO_CACHE, FileInputStream(file))
                }
                if (assetDir != null) {
                    val ctx = SodiumPetApp.instance
                    val input: InputStream = try {
                        ctx.assets.open("$assetDir/$rel")
                    } catch (e: Exception) {
                        // 关键：缺文件必须立刻 404，返回 null 会让 WebView 去访问网络并等超时
                        return notFound()
                    }
                    return WebResourceResponse(mimeOf(name), null, 200, "OK", NO_CACHE, input)
                }
                return notFound()
            }
        }

    private val NO_CACHE = mapOf("Cache-Control" to "no-cache")

    private fun notFound(): WebResourceResponse =
        WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            NO_CACHE,
            ByteArrayInputStream(ByteArray(0))
        )

    fun isAllowedExt(name: String): Boolean {
        val ext = name.substringAfterLast('.', "").lowercase()
        return ext in setOf(
            "json", "png", "jpg", "jpeg", "webp", "gif", "bmp", "svg",
            "js", "css", "html", "wasm", "moc3", "motion3", "exp3", "physics3", "cdi3",
            "txt", "md", "mp3", "m4a", "ogg", "wav", "flac", "lrc"
        )
    }

    fun mimeOf(name: String): String {
        val ext = name.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "html" -> "text/html"
            "js" -> "application/javascript"
            "css" -> "text/css"
            "json", "moc3", "model3", "motion3", "exp3", "physics3", "cdi3" -> "application/json"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "svg" -> "image/svg+xml"
            "wasm" -> "application/wasm"
            "mp3" -> "audio/mpeg"
            "m4a" -> "audio/mp4"
            "ogg" -> "audio/ogg"
            "wav" -> "audio/wav"
            "flac" -> "audio/flac"
            "txt", "md", "lrc" -> "text/plain"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
    }

    /** WebView 统一初始化：允许脚本、禁用文件访问、挂资产映射 */
    fun setupWebView(view: WebView, context: Context) {
        val settings = view.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.loadsImagesAutomatically = true
        settings.setSupportZoom(false)
        view.setBackgroundColor(0x00000000)
        view.isVerticalScrollBarEnabled = false
        view.isHorizontalScrollBarEnabled = false
        view.overScrollMode = WebView.OVER_SCROLL_NEVER
        val loader = assetLoader(context)
        view.webViewClient = object : android.webkit.WebViewClient() {
            override fun shouldInterceptRequest(
                v: WebView,
                request: android.webkit.WebResourceRequest
            ): WebResourceResponse? {
                return loader.shouldInterceptRequest(request.url)
            }
        }
        view.webChromeClient = object : android.webkit.WebChromeClient() {
            override fun onConsoleMessage(msg: android.webkit.ConsoleMessage): Boolean {
                android.util.Log.d(
                    "PetWeb",
                    "${msg.messageLevel()} ${msg.sourceId()}:${msg.lineNumber()} ${msg.message()}"
                )
                return true
            }
        }
        // 页面自己管理深浅色，禁用 WebView 的强制暗化，避免颜色被二次变换
        if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.ALGORITHMIC_DARKENING)) {
            androidx.webkit.WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)
        }
    }

    fun urlFor(view: String): String = "$HOST/assets/web/index.html?view=$view"

    fun emptyResponse(): WebResourceResponse =
        WebResourceResponse("text/plain", "utf-8", 200, "OK", NO_CACHE, ByteArrayInputStream(ByteArray(0)))
}

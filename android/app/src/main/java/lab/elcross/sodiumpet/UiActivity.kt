package lab.elcross.sodiumpet

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity

/** 通用的全屏 WebView 界面：面板 / 详情 / 资料库 / 聊天。 */
class UiActivity : AppCompatActivity() {

    private var webView: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val screenView = intent.getStringExtra(EXTRA_VIEW) ?: "panel"
        val tab = intent.getStringExtra(EXTRA_TAB) ?: ""
        val arg = intent.getStringExtra(EXTRA_ARG) ?: ""
        val route = if (screenView == "chat") "chat-page" else screenView

        val view = WebView(this).also { webView = it }
        PetAssets.setupWebView(view, this)
        view.setBackgroundColor(0xFF0D1017.toInt())
        view.addJavascriptInterface(PetBridge(this, view, "ui"), "AndroidPet")
        setContentView(view)

        val url = PetAssets.urlFor(route) +
            "&tab=" + android.net.Uri.encode(tab) +
            "&arg=" + android.net.Uri.encode(arg)
        view.loadUrl(url)
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        webView?.evaluateJavascript("window.__androidThemeRefresh&&window.__androidThemeRefresh()", null)
    }

    override fun onStart() {
        super.onStart()
        PetRuntime.screenVisible(this, true)
    }

    override fun onStop() {
        PetRuntime.screenVisible(this, false)
        super.onStop()
    }

    override fun onDestroy() {
        webView?.let { PetRuntime.detach(it) }
        webView = null
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_VIEW = "view"
        private const val EXTRA_TAB = "tab"
        private const val EXTRA_ARG = "arg"

        fun start(context: Context, view: String, tab: String = "", arg: String = "") {
            val intent = Intent(context, UiActivity::class.java).apply {
                putExtra(EXTRA_VIEW, view)
                putExtra(EXTRA_TAB, tab)
                putExtra(EXTRA_ARG, arg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }
}

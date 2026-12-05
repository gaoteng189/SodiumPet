package lab.elcross.sodiumpet

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.drawerlayout.widget.DrawerLayout
import androidx.core.view.GravityCompat
import androidx.activity.result.contract.ActivityResultContracts

class UiActivity : AppCompatActivity() {
    /** 路由 → 侧栏/标题文案 */
    private val routes = linkedMapOf(
        "panel" to R.string.nav_panel, "feed" to R.string.nav_feed, "interact" to R.string.nav_interact,
        "chat" to R.string.nav_chat, "music" to R.string.nav_music, "shop" to R.string.nav_shop,
        "photos" to R.string.nav_photos, "storage" to R.string.nav_storage, "detail" to R.string.nav_detail,
        "editor" to R.string.nav_editor, "mods" to R.string.nav_mods, "settings" to R.string.nav_settings
    )
    private lateinit var drawer: DrawerLayout
    private lateinit var scroll: ScrollView
    private lateinit var page: NativePage
    private lateinit var heading: TextView
    private lateinit var settings: NativeSettings
    private lateinit var games: NativeGamePages
    private lateinit var library: NativeLibrary
    private lateinit var chat: NativeChat
    private lateinit var music: NativeMusic
    private lateinit var editor: NativeEditor
    private lateinit var mods: NativeMods
    private var route = "panel"
    private var argument = ""
    private var sectionHistory = ArrayDeque<Pair<String,String>>()
    private val picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == RESULT_OK) refresh()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        settings = NativeSettings(this)
        games = NativeGamePages(this)
        library = NativeLibrary(this)
        chat = NativeChat(this)
        music = NativeMusic(this)
        editor = NativeEditor(this)
        mods = NativeMods(this)
        val colors = PetUiTheme.resolve(this)
        drawer = DrawerLayout(this)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(colors.bg) }
        val header = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setBackgroundColor(colors.surface) }
        val toggle = ImageButton(this).apply {
            setImageResource(R.drawable.ic_navigation)
            setColorFilter(colors.onSurface)
            setBackgroundColor(android.graphics.Color.TRANSPARENT)
            contentDescription = getString(R.string.nav_open_drawer)
            setOnClickListener { drawer.openDrawer(GravityCompat.START) }
        }
        header.addView(toggle, LinearLayout.LayoutParams(dp(52), dp(52)))
        heading = TextView(this).apply { textSize = 19f; setTextColor(colors.onSurface) }
        header.addView(heading)
        root.addView(header)
        scroll = ScrollView(this).apply { isFillViewport = true }
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18),dp(8),dp(18),dp(24)) }
        page = NativePage(this, body, colors)
        scroll.addView(body)
        root.addView(scroll, LinearLayout.LayoutParams(-1,0,1f))
        drawer.addView(root, DrawerLayout.LayoutParams(-1,-1))
        val nav = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(20))
        }
        val navPage = NativePage(this, nav, colors)
        navPage.button(getString(R.string.nav_close_drawer)) { drawer.closeDrawer(GravityCompat.START) }
        routes.forEach { (id, label) -> navPage.button(getString(label)) { navigate(id) } }
        val navScroll = ScrollView(this).apply { setBackgroundColor(colors.surface); addView(nav) }
        drawer.addView(navScroll, DrawerLayout.LayoutParams(minOf(dp(288),resources.displayMetrics.widthPixels - dp(56)), -1, Gravity.START))
        setContentView(drawer)
        ViewCompat.setOnApplyWindowInsetsListener(drawer) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom)
            insets
        }
        androidx.core.view.WindowCompat.getInsetsController(window, drawer).apply {
            isAppearanceLightStatusBars = !colors.night
            isAppearanceLightNavigationBars = !colors.night
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (drawer.isDrawerOpen(GravityCompat.START)) drawer.closeDrawer(GravityCompat.START)
                else if (sectionHistory.isNotEmpty()) {
                    val prev = sectionHistory.removeLast()
                    route = prev.first; argument = prev.second; refresh()
                    scroll.scrollTo(0, 0)
                } else finish()
            }
        })
        route = savedInstanceState?.getString("route") ?: initialRoute(intent)
        argument = savedInstanceState?.getString("arg") ?: intent.getStringExtra("arg").orEmpty()
        refresh()
    }

    private fun initialRoute(i:Intent):String = when(val v = i.getStringExtra("view")) {
        "panel" -> i.getStringExtra("tab").orEmpty().ifEmpty { "panel" }
        else -> v ?: "panel"
    }

    fun navigate(route:String, arg:String = "") {
        drawer.closeDrawer(GravityCompat.START)
        if (route != this.route || arg != argument) sectionHistory.addLast(this.route to argument)
        this.route = route
        argument = arg
        refresh()
        scroll.scrollTo(0, 0)
    }

    fun refresh() {
        if (!::page.isInitialized || isDestroyed) return
        heading.text = routes[route]?.let { getString(it) } ?: getString(R.string.nav_pet)
        page.body.removeAllViews()
        // 页面切换时先摘掉音乐页的监听，避免后台的播放进度把别的页面刷掉
        music.close()
        when (route) {
            "settings" -> settings.show(page, argument.ifEmpty { "graphic" })
            "storage", "photos" -> library.show(page, route)
            "music" -> music.show(page, argument)
            "editor" -> editor.show(page, argument)
            "mods" -> mods.show(page, argument)
            "chat" -> chat.show(page)
            else -> games.show(page, route)
        }
    }
    fun pick(kind: String) {
        picker.launch(Intent(this,PickerActivity::class.java).putExtra("kind",kind))
    }
    fun refreshLyricControl() {
        if (route == "music" || (route == "settings" && argument == "interact") ||
            (route == "editor" && argument == "lyric")) refresh()
    }
    fun toast(message:String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    private fun dp(v:Int) = (resources.displayMetrics.density * v + 0.5f).toInt()

    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        out.putString("route",route)
        out.putString("arg",argument)
    }
    override fun onStart() { super.onStart(); PetRuntime.screenVisible(this,true); refreshLyricControl() }
    override fun onStop() { PetRuntime.screenVisible(this,false); super.onStop() }
    override fun onDestroy() { chat.close(); music.close(); super.onDestroy() }

    companion object {
        fun start(context: Context, view:String, tab:String = "", arg:String = "") {
            context.startActivity(Intent(context,UiActivity::class.java).putExtra("view",view)
                .putExtra("tab",tab).putExtra("arg",arg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}

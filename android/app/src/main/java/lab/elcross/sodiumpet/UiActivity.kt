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
    private lateinit var backButton: ImageButton
    private lateinit var settings: NativeSettings
    private lateinit var games: NativeGamePages
    private lateinit var library: NativeLibrary
    private lateinit var chat: NativeChat
    private lateinit var music: NativeMusic
    private lateinit var editor: NativeEditor
    private lateinit var mods: NativeMods
    private var route = "panel"
    private var argument = ""
    private data class Location(val route: String, val argument: String, val scrollY: Int)
    private val sectionHistory = ArrayDeque<Location>()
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
            setOnClickListener { drawer.openDrawer(GravityCompat.END) }
        }
        heading = TextView(this).apply { textSize = 19f; setTextColor(colors.onSurface) }
        backButton = ImageButton(this).apply {
            setImageResource(R.drawable.ic_return)
            setColorFilter(colors.onSurface)
            val ripple = android.util.TypedValue()
            theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true)
            setBackgroundResource(ripple.resourceId)
            setOnClickListener {
                if (route == "panel" || (sectionHistory.isEmpty() && !isSettingsDetail())) returnHome()
                else backOneLevel()
            }
        }
        header.addView(backButton, LinearLayout.LayoutParams(dp(52), dp(52)))
        header.addView(heading, LinearLayout.LayoutParams(0, -2, 1f))
        header.addView(toggle, LinearLayout.LayoutParams(dp(52), dp(52)))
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
        navPage.button(getString(R.string.nav_close_drawer)) { drawer.closeDrawer(GravityCompat.END) }
        routes.forEach { (id, label) -> navPage.button(getString(label)) { navigate(id) } }
        val navScroll = ScrollView(this).apply { setBackgroundColor(colors.surface); addView(nav) }
        drawer.addView(navScroll, DrawerLayout.LayoutParams(minOf(dp(288),resources.displayMetrics.widthPixels - dp(56)), -1, GravityCompat.END))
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
                if (drawer.isDrawerOpen(GravityCompat.END)) drawer.closeDrawer(GravityCompat.END)
                else backOneLevel()
            }
        })
        route = savedInstanceState?.getString("route") ?: initialRoute(intent)
        argument = savedInstanceState?.getString("arg") ?: intent.getStringExtra("arg").orEmpty()
        savedInstanceState?.getStringArrayList("historyRoutes")?.let { routes ->
            val arguments = savedInstanceState.getStringArrayList("historyArgs").orEmpty()
            val positions = savedInstanceState.getIntArray("historyScroll")
            routes.forEachIndexed { index, name ->
                sectionHistory.addLast(Location(name, arguments.getOrNull(index).orEmpty(), positions?.getOrNull(index) ?: 0))
            }
        }
        refresh()
        savedInstanceState?.let { restoreScroll(it.getInt("scrollY")) }
    }

    private fun initialRoute(i:Intent):String = when(val v = i.getStringExtra("view")) {
        "panel" -> i.getStringExtra("tab").orEmpty().ifEmpty { "panel" }
        else -> v ?: "panel"
    }

    fun navigate(route:String, arg:String = "") {
        drawer.closeDrawer(GravityCompat.END)
        if (route == this.route && arg == argument) return
        if (route == "settings" && arg.isEmpty() && isSettingsDetail()) {
            backOneLevel()
            return
        }
        sectionHistory.addLast(Location(this.route, argument, scroll.scrollY))
        this.route = route
        argument = arg
        refresh()
        scroll.scrollTo(0, 0)
    }

    private fun isSettingsDetail() = route == "settings" && settings.sectionTitle(argument) != null

    private fun returnHome() {
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP))
        finish()
    }

    private fun backOneLevel() {
        val previous = sectionHistory.lastOrNull()
        if (isSettingsDetail() && (previous?.route != "settings" || previous.argument.isNotEmpty())) {
            argument = ""
            refresh()
            scroll.scrollTo(0, 0)
        } else if (previous != null) {
            sectionHistory.removeLast()
            route = previous.route
            argument = previous.argument
            refresh()
            restoreScroll(previous.scrollY)
        } else finish()
    }

    private fun restoreScroll(y: Int) {
        scroll.post { scroll.scrollTo(0, y) }
    }

    fun refresh() {
        if (!::page.isInitialized || isDestroyed) return
        val section = if (route == "settings") settings.sectionTitle(argument) else null
        heading.text = section ?: getString(routes[route] ?: R.string.nav_pet)
        backButton.contentDescription = getString(when {
            section != null -> R.string.nav_back_settings
            route == "panel" || sectionHistory.isEmpty() -> R.string.nav_back_home
            else -> R.string.nav_back
        })
        page.body.removeAllViews()
        // 商店和背包的按钮阴影会延伸到行间与页边距，仍由外层 ScrollView 限制滚动范围。
        val inventory = route == "shop" || route == "feed"
        page.body.clipToPadding = !inventory && !(route == "settings" && argument == "save")
        page.body.clipChildren = !inventory
        // 页面切换时先摘掉音乐页的监听，避免后台的播放进度把别的页面刷掉
        music.close()
        when (route) {
            "settings" -> settings.show(page, argument)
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
        out.putInt("scrollY", scroll.scrollY)
        out.putStringArrayList("historyRoutes", ArrayList(sectionHistory.map { it.route }))
        out.putStringArrayList("historyArgs", ArrayList(sectionHistory.map { it.argument }))
        out.putIntArray("historyScroll", sectionHistory.map { it.scrollY }.toIntArray())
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

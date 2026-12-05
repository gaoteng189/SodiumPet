package lab.elcross.sodiumpet

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Display
import android.view.Gravity
import android.view.WindowManager
import android.widget.TextView
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.view.View
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs

/**
 * 前台服务：持有悬浮桌宠窗口（可交互）与气泡窗口（不可触摸）。
 * 模型、气泡和菜单绑定到同一块屏幕。
 */
class OverlayService : Service(), DisplayManager.DisplayListener {

    private lateinit var overlayContext: Context
    private lateinit var wm: WindowManager
    private var overlayDisplayId = Display.DEFAULT_DISPLAY
    private var overlay: PetOverlayView? = null
    private var petParams: WindowManager.LayoutParams? = null
    private var bubbleView: TextView? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private lateinit var prefs: android.content.SharedPreferences

    /** 参考尺寸：与渲染层的 DESIGN_W / DESIGN_H 一致 */
    private val designWidthDp = 200
    private val designHeightDp = 470
    private var userVisible = true
    private var edgeSnap = true
    private var scale = DEFAULT_SCALE
    val hasOverlay get() = overlay != null
    private val handler = Handler(android.os.Looper.getMainLooper())
    private val hideBubble = Runnable { bubbleView?.visibility = View.INVISIBLE }
    private val heartbeat = object : Runnable {
        override fun run() {
            NativeGame.tick()
            handler.postDelayed(this, PetTiming.HEARTBEAT_MS)
        }
    }
    private var activeSkin = ""
    private var menuView: MenuOverlayView? = null
    private var menuParams: WindowManager.LayoutParams? = null
    private var lyricView: LyricOverlayView? = null
    private var lyricParams: WindowManager.LayoutParams? = null
    private var musicListener: (() -> Unit)? = null
    private val bubbleWidthDp = 280
    private val bubbleHeightDp = 150

    override fun onCreate() {
        super.onCreate()
        setupWindowManager()
        getSystemService(DisplayManager::class.java).registerDisplayListener(this, null)
        prefs = getSharedPreferences("overlay", MODE_PRIVATE)
        edgeSnap = prefs.getBoolean("edgeSnap", true)
        scale = prefs.getFloat("scale", DEFAULT_SCALE).coerceIn(MIN_SCALE, MAX_SCALE)
        PetRuntime.service = this
        startForeground(NOTIFICATION_ID, buildNotification())
        NativeGame.onConfigChanged = ::applyConfig
        NativeGame.onMessage = ::say
        PetMusic.init(this)
        val listener: () -> Unit = { handler.post { refreshLyric() } }
        musicListener = listener
        PetMusic.addListener(listener)
        applyConfig()
        handler.post(heartbeat)
    }

    private fun setupWindowManager() {
        // 桌宠、气泡和菜单共用桌面屏幕的窗口上下文。
        val homeDisplay = getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
        val displayContext = createDisplayContext(homeDisplay)
        overlayContext = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            displayContext.createWindowContext(overlayType(), null)
        } else displayContext
        wm = overlayContext.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        @Suppress("DEPRECATION")
        overlayDisplayId = wm.defaultDisplay.displayId
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelfSafely(); return START_NOT_STICKY
            }
            ACTION_TOGGLE -> {
                toggleVisibility(); return START_STICKY
            }
            ACTION_QUIT -> {
                quitApp(); return START_NOT_STICKY
            }
        }
        if (overlay == null) {
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, R.string.overlay_permission_hint, Toast.LENGTH_LONG).show()
                stopSelfSafely()
                return START_NOT_STICKY
            }
            addOverlay()
        }
        return START_STICKY
    }

    // ---------------------------------------------------------------- 悬浮窗

    private fun addOverlay() {
        val dm = overlayContext.resources.displayMetrics
        val width = scaledPixels(designWidthDp, scale)
        val height = scaledPixels(designHeightDp, scale)
        val view = PetOverlayView(overlayContext, this)
        val lp = WindowManager.LayoutParams(
            width,
            height,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            val maxX = (dm.widthPixels - width).coerceAtLeast(0)
            val maxY = (dm.heightPixels - height).coerceAtLeast(-dp(110))
            x = prefs.getInt("x", maxX - dp(8)).coerceIn(0, maxX)
            y = prefs.getInt("y", maxY).coerceIn(-dp(110), maxY)
        }
        view.layoutParams = lp
        try {
            wm.addView(view, lp)
        } catch (err: Exception) {
            Toast.makeText(this, getString(R.string.overlay_create_failed, err.message), Toast.LENGTH_LONG).show()
            stopSelfSafely()
            return
        }
        overlay = view
        petParams = lp
        activeSkin = NativeGame.config.optString("currentSkin", "xiaona")
        view.avatar.load(activeSkin)
        addBubbleWindow()
        refreshVisibility()
        syncBubblePosition()
    }

    private fun addBubbleWindow() {
        if (bubbleView != null) return
        val view = TextView(overlayContext).apply {
            textSize = 14f
            maxLines = 5
            gravity = Gravity.CENTER
            setPadding(dp(12), dp(8), dp(12), dp(8))
            visibility = View.INVISIBLE
        }
        val lp = WindowManager.LayoutParams(
            dp(bubbleWidthDp),
            dp(bubbleHeightDp),
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            alpha = 0.8f
        }
        try {
            wm.addView(view, lp)
        } catch (_: Exception) {
            return
        }
        bubbleView = view
        bubbleParams = lp

    }

    private fun syncBubblePosition() {
        val pet = petParams ?: return
        val bubble = bubbleParams ?: return
        bubble.x = pet.x + (pet.width - bubble.width) / 2
        bubble.y = pet.y - bubble.height + dp(6)
        bubbleView?.let { runCatching { wm.updateViewLayout(it, bubble) } }
    }

    fun updateOverlayLayout(lp: WindowManager.LayoutParams, snap: Boolean) {
        val dm = overlayContext.resources.displayMetrics
        val maxX = dm.widthPixels - lp.width
        val maxY = dm.heightPixels - lp.height
        lp.x = lp.x.coerceIn(0, maxX.coerceAtLeast(0))
        lp.y = lp.y.coerceIn(-dp(110), maxY.coerceAtLeast(-dp(110)))
        if (snap) {
            val edge = dp(24)
            if (edgeSnap && abs(lp.x) < edge) lp.x = 0
            if (edgeSnap && abs(lp.x - maxX) < edge) lp.x = maxX
            if (edgeSnap && abs(lp.y - maxY) < edge) lp.y = maxY
            prefs.edit().putInt("x", lp.x).putInt("y", lp.y).apply()
        }
        overlay?.let { runCatching { wm.updateViewLayout(it, lp) } }
        syncBubblePosition()
    }

    private fun scaledPixels(designDp: Int, zoom: Float): Int {
        val dm = overlayContext.resources.displayMetrics
        val unit = minOf(dm.density, dm.widthPixels / (designWidthDp * MAX_SCALE),
            dm.heightPixels / (designHeightDp * MAX_SCALE))
        return (designDp * unit * zoom).toInt().coerceAtLeast(1)
    }

    /** 当前缩放（相对 DESIGN 尺寸） */
    fun currentScale(): Float = scale

    /** 捏合过程中的实时预览：只改窗口，不改引擎配置 */
    fun previewScale(next: Float) {
        setScale(next, commitToEngine = false, persist = false)
    }

    /** 捏合/按钮结束后写回引擎配置（引擎会广播 config，布局随即同步） */
    fun commitScale() {
        NativeGame.configure(JSONObject().put("scale", scale.toDouble()))
    }

    fun adjustScale(delta: Float) {
        val target = (scale + delta).coerceIn(MIN_SCALE, MAX_SCALE)
        android.util.Log.i("PetMenu", "adjustScale delta=$delta from=$scale target=$target")
        if (target == scale) return
        setScale(target, commitToEngine = true)
    }

    private fun setScale(next: Float, commitToEngine: Boolean, persist: Boolean = true) {
        val target = next.coerceIn(MIN_SCALE, MAX_SCALE)
        if (Math.abs(target - scale) < 0.005f) {
            if (commitToEngine) commitScale()
            return
        }
        scale = target
        val lp = petParams
        val view = overlay
        if (lp != null && view != null) {
            lp.width = scaledPixels(designWidthDp, target)
            lp.height = scaledPixels(designHeightDp, target)
            val dm = overlayContext.resources.displayMetrics
            lp.x = lp.x.coerceIn(0, (dm.widthPixels - lp.width).coerceAtLeast(0))
            lp.y = lp.y.coerceIn(0, (dm.heightPixels - lp.height).coerceAtLeast(0))
            runCatching { wm.updateViewLayout(view, lp) }
            syncBubblePosition()
        }
        if (persist) prefs.edit().putFloat("scale", target).apply()
        if (commitToEngine) commitScale()
    }

    fun applyConfig() {
        val cfg = NativeGame.config
        edgeSnap = cfg.optBoolean("edgeSnap", true)
        setScale(cfg.optDouble("scale", DEFAULT_SCALE.toDouble()).toFloat(), false)
        val skin = cfg.optString("currentSkin", "xiaona")
        if (skin != activeSkin) {
            activeSkin = skin
            overlay?.avatar?.load(skin)
        }
        if (cfg.optBoolean("lyricEnabled", false)) ensureLyric() else removeLyric()
        if (lyricView != null) {
            applyLyricStyle()
            refreshLyric()
        }
        refreshVisibility()
    }

    // ---------------------------------------------------------------- 歌词浮窗

    fun toggleLyric() {
        val enabled = !NativeGame.config.optBoolean("lyricEnabled", false)
        NativeGame.configure(JSONObject().put("lyricEnabled", enabled))
        Toast.makeText(this, getString(if (enabled) R.string.lyric_enabled_toast else R.string.lyric_disabled_toast), Toast.LENGTH_SHORT).show()
    }

    private fun ensureLyric() {
        if (lyricView != null) {
            applyLyricStyle()
            refreshLyric()
            return
        }
        val dm = overlayContext.resources.displayMetrics
        val view = LyricOverlayView(
            overlayContext,
            onClose = { NativeGame.configure(JSONObject().put("lyricEnabled", false)) },
            onTap = { PetMusic.toggle() },
            onDrag = { dx, dy, finished -> dragLyric(dx, dy, finished) }
        )
        val lp = WindowManager.LayoutParams(
            (dm.widthPixels - dp(24)).coerceAtLeast(dp(160)),
            dp(58),
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = prefs.getInt("lyricX", dp(12)).coerceIn(0, (dm.widthPixels - width).coerceAtLeast(0))
            y = prefs.getInt("lyricY", dm.heightPixels / 3).coerceIn(0, (dm.heightPixels - height).coerceAtLeast(0))
        }
        if (runCatching { wm.addView(view, lp) }.isFailure) return
        lyricView = view
        lyricParams = lp
        applyLyricStyle()
        refreshLyric()
    }

    private fun applyLyricStyle() {
        val view = lyricView ?: return
        val cfg = NativeGame.config
        view.applyStyle(
            parseCssColor(cfg.optString("lyricBg"), 0x8C10141E.toInt()),
            parseCssColor(cfg.optString("lyricColor"), android.graphics.Color.WHITE),
            parseCssColor(cfg.optString("lyricOutline"), android.graphics.Color.BLACK),
            cfg.optDouble("lyricSize", 20.0).toFloat()
        )
    }

    private fun refreshLyric() {
        lyricView?.setLine(PetMusic.displayLine())
    }

    private fun dragLyric(dx: Int, dy: Int, finished: Boolean) {
        val lp = lyricParams ?: return
        val view = lyricView ?: return
        val dm = overlayContext.resources.displayMetrics
        if (dx != 0 || dy != 0) {
            lp.x = (lp.x + dx).coerceIn(0, (dm.widthPixels - lp.width).coerceAtLeast(0))
            lp.y = (lp.y + dy).coerceIn(0, (dm.heightPixels - lp.height).coerceAtLeast(0))
            runCatching { wm.updateViewLayout(view, lp) }
        }
        if (finished) prefs.edit().putInt("lyricX", lp.x).putInt("lyricY", lp.y).apply()
    }

    private fun removeLyric() {
        val view = lyricView ?: return
        lyricView = null
        lyricParams = null
        runCatching { wm.removeView(view) }
    }

    fun say(message: String) {
        if (message.isBlank() || !userVisible || PetRuntime.hasScreenOn(overlayDisplayId)) return
        val view = bubbleView ?: return
        val colors = PetUiTheme.resolve(overlayContext)
        view.setTextColor(colors.onSurface)
        view.background = GradientDrawable().apply { setColor(colors.surface); cornerRadius = dp(16).toFloat() }
        view.text = message
        view.visibility = View.VISIBLE
        handler.removeCallbacks(hideBubble)
        handler.postDelayed(hideBubble, 4500)
    }

    fun petTapped() {
        say(NativeGame.action("pet"))
        overlay?.avatar?.motion("nod")
        overlay?.avatar?.expression("happy")
        handler.postDelayed({ overlay?.avatar?.expression(null) }, 1600L)
    }

    fun toggleVisibility() {
        userVisible = !userVisible
        refreshVisibility()
    }

    fun refreshVisibility() {
        val visible = userVisible && !PetRuntime.hasScreenOn(overlayDisplayId)
        // Keep the engine attached and measured for timers and photo capture.
        petParams?.let { lp ->
            val flags = if (visible && !NativeGame.config.optBoolean("clickThrough")) lp.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv()
                else lp.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            lp.flags = flags
            lp.alpha = if (visible) 1f else 0f
            overlay?.let { runCatching { wm.updateViewLayout(it, lp) } }
        }
        if (!visible) hideBubble.run()
        if (!visible) closeMenu()
    }

    // ---------------------------------------------------------------- 菜单 / 动作

    fun showMenu() {
        if (menuView != null) {
            android.util.Log.i("PetMenu", "toggle off")
            closeMenu()
            return
        }
        if (overlay == null) return
        android.util.Log.i("PetMenu", "show")
        val view = MenuOverlayView(overlayContext, this, PetUiTheme.resolve(overlayContext)) { closeMenu() }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
        }
        view.layoutParams = lp
        val ok = runCatching { wm.addView(view, lp) }.isSuccess
        if (!ok) return
        menuView = view
        menuParams = lp
        view.focusMenu()
    }

    fun closeMenu() {
        val view = menuView ?: return
        android.util.Log.i("PetMenu", "close")
        menuView = null
        menuParams = null
        runCatching { wm.removeView(view) }
    }

    /** 从菜单打开面板/资料库等全屏界面 */
    fun openUi(view: String, tab: String, arg: String) {
        UiActivity.start(this, view, tab, arg)
    }

    fun capturePhoto(done: (String?) -> Unit) {
        val view = overlay ?: return done(null)
        view.avatar.capture { image ->
            val name = image?.let { bmp ->
                val file = File(File(NativeGame.home, "photos").apply { mkdirs() }, "capture-${System.currentTimeMillis()}.png")
                try {
                    file.outputStream().use { check(bmp.compress(Bitmap.CompressFormat.PNG, 100, it)) }
                    file.name
                } catch (_: Exception) {
                    file.delete()
                    null
                } finally {
                    bmp.recycle()
                }
            }
            handler.post { done(name) }
        }
    }

    fun quitApp() = stopSelfSafely()

    private fun removeAll() {
        closeMenu()
        removeLyric()
        overlay?.let { view ->
            view.avatar.release()
            runCatching { wm.removeView(view) }
        }
        overlay = null
        petParams = null
        bubbleView?.let {
            runCatching { wm.removeView(it) }
        }
        bubbleView = null
        bubbleParams = null
    }

    private fun stopSelfSafely() {
        removeAll()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    // ---------------------------------------------------------------- 通知

    private fun buildNotification(): Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.overlay_channel),
                NotificationManager.IMPORTANCE_LOW
            )
            ch.description = getString(R.string.overlay_notification)
            nm.createNotificationChannel(ch)
        }
        val openIntent = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val toggleIntent = PendingIntent.getService(
            this, 1,
            Intent(this, OverlayService::class.java).setAction(ACTION_TOGGLE),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val quitIntent = PendingIntent.getService(
            this, 2,
            Intent(this, OverlayService::class.java).setAction(ACTION_QUIT),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.overlay_notification))
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(openIntent)
            .addAction(0, getString(R.string.overlay_toggle), toggleIntent)
            .addAction(0, getString(R.string.overlay_quit), quitIntent)
            .setOngoing(true)
            .build()
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        applyConfig()
    }

    override fun onDisplayAdded(displayId: Int) {}
    override fun onDisplayChanged(displayId: Int) {}
    override fun onDisplayRemoved(displayId: Int) {
        if (displayId != overlayDisplayId || overlay == null) return
        // 多标签模拟器可能将悬浮窗分配到应用屏幕，关闭启动页时系统会移除整块屏幕。
        removeAll()
        setupWindowManager()
        addOverlay()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        NativeGame.onMessage = null
        NativeGame.onConfigChanged = null
        musicListener?.let { PetMusic.removeListener(it) }
        musicListener = null
        PetMusic.release()
        NativeGame.stop()
        getSystemService(DisplayManager::class.java).unregisterDisplayListener(this)
        if (PetRuntime.service === this) PetRuntime.service = null
        removeAll()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun overlayType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE

    private fun dp(v: Int): Int = (v * overlayContext.resources.displayMetrics.density).toInt()

    companion object {
        const val CHANNEL_ID = "overlay"
        const val NOTIFICATION_ID = 1001
        const val MIN_SCALE = 0.5f
        const val MAX_SCALE = 1.5f
        /** 与渲染层 Android 默认值保持一致 */
        const val DEFAULT_SCALE = 0.75f
        const val ACTION_TOGGLE = "lab.elcross.sodiumpet.TOGGLE"
        const val ACTION_STOP = "lab.elcross.sodiumpet.STOP"
        const val ACTION_QUIT = "lab.elcross.sodiumpet.QUIT"

        fun start(context: Context) {
            val intent = Intent(context, OverlayService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
            else context.startService(intent)
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, OverlayService::class.java))
        }
    }
}

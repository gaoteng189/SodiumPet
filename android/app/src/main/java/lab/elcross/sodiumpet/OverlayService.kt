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
import android.view.WindowInsets
import android.util.Size
import android.widget.TextView
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.view.View
import android.view.MotionEvent
import android.widget.FrameLayout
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
    private var host: FrameLayout? = null
    private var petParams: WindowManager.LayoutParams? = null
    val petX get() = petParams?.x ?: 0
    val petY get() = petParams?.y ?: 0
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
    private var lyricView: LyricOverlayView? = null
    private var lyricParams: WindowManager.LayoutParams? = null
    private var musicListener: (() -> Unit)? = null
    private val bubbleMaxWidthDp = 190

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
        val area = overlayArea()
        val width = scaledPixels(designWidthDp, scale, area)
        val height = scaledPixels(designHeightDp, scale, area)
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
            title = "SodiumPet character"
            gravity = Gravity.TOP or Gravity.LEFT
            val maxX = (area.width - width).coerceAtLeast(0)
            val maxY = (area.height - height).coerceAtLeast(-dp(110))
            x = prefs.getInt("x", maxX - dp(8)).coerceIn(0, maxX)
            y = prefs.getInt("y", maxY).coerceIn(-dp(110), maxY)
        }
        val root = FrameLayout(overlayContext).apply {
            addView(view, FrameLayout.LayoutParams(width, height, Gravity.TOP or Gravity.LEFT))
            setOnTouchListener { _, event ->
                if (menuView == null) false else {
                    if (event.actionMasked == MotionEvent.ACTION_DOWN || event.actionMasked == MotionEvent.ACTION_OUTSIDE) closeMenu()
                    true
                }
            }
        }
        try {
            wm.addView(root, lp)
        } catch (err: Exception) {
            Toast.makeText(this, getString(R.string.overlay_create_failed, err.message), Toast.LENGTH_LONG).show()
            stopSelfSafely()
            return
        }
        overlay = view
        host = root
        petParams = lp
        activeSkin = NativeGame.config.optString("currentSkin", "xiaona")
        view.avatar.load(activeSkin)
        addBubbleWindow()
        // The lyric subwindow needs the character's token, assigned during the first traversal.
        root.post { if (host === root) applyConfig() }
        refreshVisibility()
    }

    private fun addBubbleWindow() {
        if (bubbleView != null) return
        val view = TextView(overlayContext).apply {
            textSize = 14f
            maxLines = 5
            ellipsize = android.text.TextUtils.TruncateAt.END
            gravity = Gravity.CENTER
            setPadding(dp(10), dp(5), dp(10), dp(5))
            visibility = View.INVISIBLE
        }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.LEFT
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

    private fun syncBubblePosition(measureText: Boolean = false) {
        val pet = petParams ?: return
        val bubble = bubbleParams ?: return
        val view = bubbleView ?: return
        if (view.visibility != View.VISIBLE) return
        val area = overlayArea()
        val margin = dp(4)
        if (measureText) {
            val maxWidth = minOf(dp(bubbleMaxWidthDp), area.width - 2 * margin).coerceAtLeast(1)
            view.measure(
                View.MeasureSpec.makeMeasureSpec(maxWidth, View.MeasureSpec.AT_MOST),
                View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
            )
            bubble.width = view.measuredWidth
            bubble.height = view.measuredHeight
        }
        bubble.x = (pet.x + (pet.width - bubble.width) / 2)
            .coerceIn(margin, (area.width - bubble.width - margin).coerceAtLeast(margin))
        val above = pet.y - bubble.height + dp(6)
        val y = if (above >= margin) above else pet.y + pet.height + margin
        bubble.y = y.coerceIn(margin, (area.height - bubble.height - margin).coerceAtLeast(margin))
        runCatching { wm.updateViewLayout(view, bubble) }
    }

    fun movePet(x: Int, y: Int, snap: Boolean) {
        val lp = petParams ?: return
        if (menuView != null) closeMenu()
        val area = overlayArea()
        val maxX = area.width - lp.width
        val maxY = area.height - lp.height
        lp.x = x.coerceIn(0, maxX.coerceAtLeast(0))
        lp.y = y.coerceIn(-dp(110), maxY.coerceAtLeast(-dp(110)))
        if (snap) {
            val edge = dp(24)
            if (edgeSnap && abs(lp.x) < edge) lp.x = 0
            if (edgeSnap && abs(lp.x - maxX) < edge) lp.x = maxX
            if (edgeSnap && abs(lp.y - maxY) < edge) lp.y = maxY
            prefs.edit().putInt("x", lp.x).putInt("y", lp.y).apply()
        }
        host?.let { wm.updateViewLayout(it, lp) }
        syncBubblePosition()
    }

    private fun overlayArea(): Size {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val metrics = wm.currentWindowMetrics
            val insets = metrics.windowInsets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            return Size((metrics.bounds.width() - insets.left - insets.right).coerceAtLeast(1),
                (metrics.bounds.height() - insets.top - insets.bottom).coerceAtLeast(1))
        }
        val dm = overlayContext.resources.displayMetrics
        return Size(dm.widthPixels, dm.heightPixels)
    }

    private fun scaledPixels(designDp: Int, zoom: Float, area: Size): Int {
        val unit = minOf(overlayContext.resources.displayMetrics.density, area.width / (designWidthDp * MAX_SCALE),
            area.height / (designHeightDp * MAX_SCALE))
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
        resizePet()
        if (persist) prefs.edit().putFloat("scale", target).apply()
        if (commitToEngine) commitScale()
    }

    private fun resizePet() {
        val lp = petParams ?: return
        val view = overlay ?: return
        val area = overlayArea()
        val width = scaledPixels(designWidthDp, scale, area)
        val height = scaledPixels(designHeightDp, scale, area)
        val x = lp.x.coerceIn(0, (area.width - width).coerceAtLeast(0))
        val y = lp.y.coerceIn(-dp(110), (area.height - height).coerceAtLeast(-dp(110)))
        if (lp.width == width && lp.height == height && lp.x == x && lp.y == y) return
        closeMenu()
        lp.width = width
        lp.height = height
        lp.x = x
        lp.y = y
        view.layoutParams = FrameLayout.LayoutParams(width, height, Gravity.TOP or Gravity.LEFT)
        host?.let { wm.updateViewLayout(it, lp) }
        syncBubblePosition()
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
        if (lyricView != null) return
        val characterToken = host?.windowToken ?: return
        val dm = overlayContext.resources.displayMetrics
        val view = LyricOverlayView(
            overlayContext,
            onClose = {
                NativeGame.configure(JSONObject().put("lyricEnabled", false))
                PetRuntime.lyricClosed()
            },
            onTap = { PetMusic.toggle() },
            onDrag = { dx, dy, finished -> dragLyric(dx, dy, finished) }
        )
        val lp = WindowManager.LayoutParams(
            (dm.widthPixels - dp(24)).coerceAtLeast(dp(160)),
            dp(58),
            WindowManager.LayoutParams.TYPE_APPLICATION_ATTACHED_DIALOG,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            token = characterToken
            title = "SodiumPet lyrics"
            gravity = Gravity.TOP or Gravity.LEFT
            x = prefs.getInt("lyricX", dp(12)).coerceIn(0, (dm.widthPixels - width).coerceAtLeast(0))
            y = prefs.getInt("lyricY", dm.heightPixels / 3).coerceIn(0, (dm.heightPixels - height).coerceAtLeast(0))
        }
        if (runCatching { wm.addView(view, lp) }.onFailure {
                android.util.Log.w("SodiumPet", "Could not attach lyrics to the character window", it)
            }.isFailure) return
        lyricView = view
        lyricParams = lp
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
        resizeLyric()
    }

    private fun resizeLyric() {
        val view = lyricView ?: return
        val lp = lyricParams ?: return
        val dm = overlayContext.resources.displayMetrics
        val width = (dm.widthPixels - dp(24)).coerceAtLeast(1)
        val height = view.preferredHeight.coerceAtMost(dm.heightPixels)
        val x = lp.x.coerceIn(0, dm.widthPixels - width)
        val y = lp.y.coerceIn(0, dm.heightPixels - height)
        if (lp.width == width && lp.height == height && lp.x == x && lp.y == y) return
        lp.width = width
        lp.height = height
        lp.x = x
        lp.y = y
        wm.updateViewLayout(view, lp)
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
        syncBubblePosition(measureText = true)
        handler.removeCallbacks(hideBubble)
        handler.postDelayed(hideBubble, 4500)
    }

    fun petTapped() {
        if (menuView != null) {
            closeMenu()
            return
        }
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
        val touchable = visible && !NativeGame.config.optBoolean("clickThrough")
        if (!touchable) closeMenu()
        // Keep the engine attached and measured for timers and photo capture.
        petParams?.let { lp ->
            val flags = if (touchable) lp.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv()
                else lp.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            lp.flags = flags
            lp.alpha = if (visible) 1f else 0f
            if (menuView == null) host?.let { wm.updateViewLayout(it, lp) }
        }
        if (!visible) hideBubble.run()
    }

    // ---------------------------------------------------------------- 菜单 / 动作

    fun showMenu() {
        if (menuView != null) {
            android.util.Log.i("PetMenu", "toggle off")
            closeMenu()
            return
        }
        val root = host ?: return
        val pet = petParams ?: return
        val avatar = overlay ?: return
        val area = overlayArea()
        val gap = dp(6)
        val rightSpace = area.width - pet.x - pet.width
        val sideSpace = maxOf(pet.x, rightSpace) - 2 * gap
        val aboveSpace = pet.y
        val belowSpace = area.height - pet.y - pet.height
        // Use space above or below a large pet when at least three rows fit.
        // Otherwise let the card overlap the pet slightly on the roomier side.
        val verticalRoom = maxOf(aboveSpace, belowSpace) - 2 * gap
        val stacked = sideSpace < dp(120) && verticalRoom >= dp(144)
        val screenWidth = (area.width - 2 * gap).coerceAtLeast(1)
        val width = minOf(dp(152), if (sideSpace >= dp(120)) sideSpace else screenWidth)
        val height = minOf(dp(300), if (stacked) verticalRoom else area.height - 2 * gap).coerceAtLeast(1)
        val menu = MenuOverlayView(overlayContext, this, PetUiTheme.resolve(overlayContext), ::closeMenu)
        menu.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.AT_MOST))
        val h = menu.measuredHeight
        val preferredX = if (!stacked) {
            if (rightSpace >= pet.x) pet.x + pet.width + gap else pet.x - gap - width
        } else pet.x + (pet.width - width) / 2
        val x = preferredX.coerceIn(gap, (area.width - gap - width).coerceAtLeast(gap))
        val y = if (!stacked) (pet.y + (pet.height - h) / 2).coerceIn(gap, (area.height - h - gap).coerceAtLeast(gap))
            else if (aboveSpace > belowSpace) pet.y - gap - h else pet.y + pet.height + gap

        // Enlarge the existing window to the union of the two rectangles. Keep the model's
        // surface attached at its original size and screen position throughout the gesture.
        val left = minOf(pet.x, x)
        val top = minOf(pet.y, y)
        val expanded = WindowManager.LayoutParams().apply {
            copyFrom(pet)
            this.x = left
            this.y = top
            this.width = maxOf(pet.x + pet.width, x + width) - left
            this.height = maxOf(pet.y + pet.height, y + h) - top
            flags = (flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()) or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
        }
        avatar.layoutParams = FrameLayout.LayoutParams(pet.width, pet.height, Gravity.TOP or Gravity.LEFT).apply {
            leftMargin = pet.x - left
            topMargin = pet.y - top
        }
        menuView = menu
        root.addView(menu, FrameLayout.LayoutParams(width, h, Gravity.TOP or Gravity.LEFT).apply {
            leftMargin = x - left
            topMargin = y - top
        })
        hideBubble.run()
        wm.updateViewLayout(root, expanded)
        menu.focusMenu()
    }

    fun closeMenu() {
        val view = menuView ?: return
        android.util.Log.i("PetMenu", "close")
        menuView = null
        val root = host ?: return
        val pet = petParams ?: return
        root.removeView(view)
        overlay?.layoutParams = FrameLayout.LayoutParams(pet.width, pet.height, Gravity.TOP or Gravity.LEFT)
        wm.updateViewLayout(root, pet)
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
        }
        host?.let { runCatching { wm.removeView(it) } }
        host = null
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
        closeMenu()
        resizePet()
        applyConfig()
    }

    override fun onDisplayAdded(displayId: Int) {}
    override fun onDisplayChanged(displayId: Int) {
        if (displayId == overlayDisplayId) {
            resizePet()
            resizeLyric()
            syncBubblePosition(measureText = true)
        }
    }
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

package lab.elcross.sodiumpet

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.ScrollView
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.io.File

/** 启动页：检查悬浮窗权限、启动/停止桌宠，外观跟随面板里的主题设置。 */
class MainActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_INSTALL_APK = "installApk"
    }

    private lateinit var root: LinearLayout
    private lateinit var title: TextView
    private lateinit var subtitle: TextView
    private lateinit var status: TextView
    private lateinit var hint: TextView
    private lateinit var startBtn: Button
    private lateinit var stopBtn: Button
    private lateinit var updateBtn: Button
    private val secondary = mutableListOf<Button>()
    private var pending: String? = null
    private var waitingPermission = false
    private var startingAt = 0L
    private var available: UpdateInfo? = null
    private var checkedThisSession = false
    private val refresh = Runnable { updateLaunch() }
    private lateinit var colors: PetColors

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        pending = savedInstanceState?.getString("pending")
        waitingPermission = savedInstanceState?.getBoolean("waitingPermission") ?: false
        startingAt = savedInstanceState?.getLong("startingAt") ?: 0L
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(48), dp(24), dp(24))
            gravity = Gravity.CENTER_HORIZONTAL
        }

        title = TextView(this).apply {
            text = getString(R.string.app_name)
            textSize = 26f
            gravity = Gravity.CENTER
        }
        subtitle = TextView(this).apply {
            text = getString(R.string.home_subtitle)
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, dp(24))
        }
        status = TextView(this).apply {
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(18))
        }

        root.addView(ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }, LinearLayout.LayoutParams(dp(80), dp(80)).apply { bottomMargin = dp(12) })
        root.addView(title)
        root.addView(subtitle)
        root.addView(status)

        startBtn = button(getString(R.string.home_start), primary = true) {
            if (PetRuntime.running) go("panel") else go("start")
        }
        root.addView(startBtn)

        stopBtn = button(getString(R.string.home_stop)) {
            OverlayService.stop(this)
            status.postDelayed({ refreshStatus() }, 300)
        }

        updateBtn = Button(this).apply {
            textSize = 14f
            isAllCaps = false
            visibility = View.GONE
            setOnClickListener { available?.let { info -> UpdateFlow(this@MainActivity).prompt(info) } }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(44)
            ).apply { bottomMargin = dp(10) }
        }
        root.addView(updateBtn)
        root.addView(button(getString(R.string.nav_settings)) { UiActivity.start(this, "settings") })
        root.addView(button(getString(R.string.menu_feed)) { go("feed") })
        root.addView(button(getString(R.string.menu_chat)) { go("chat") })
        root.addView(button(getString(R.string.menu_music)) { go("music") })
        root.addView(button(getString(R.string.menu_library)) { go("storage") })

        hint = TextView(this).apply {
            text = getString(R.string.home_hint)
            textSize = 11f
            gravity = Gravity.CENTER
            setPadding(0, dp(24), 0, 0)
            setLineSpacing(dp(4).toFloat(), 1f)
        }
        root.addView(stopBtn)
        root.addView(hint)

        setContentView(ScrollView(this).apply { isFillViewport = true; addView(root) })
        colors = PetUiTheme.resolve(this)
        applyTheme()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        applyTheme()
        if (waitingPermission) {
            waitingPermission = false
            if (Settings.canDrawOverlays(this)) startRequested() else pending = null
        }
        updateLaunch()
        autoCheckUpdates()
        installFromNotification()
    }

    override fun onStart() {
        super.onStart()
        PetRuntime.screenVisible(this, true)
    }

    override fun onStop() {
        PetRuntime.screenVisible(this, false)
        super.onStop()
    }

    override fun onPause() {
        status.removeCallbacks(refresh)
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("pending", pending)
        outState.putBoolean("waitingPermission", waitingPermission)
        outState.putLong("startingAt", startingAt)
    }

    private fun go(destination: String) {
        pending = destination
        if (PetRuntime.running) {
            updateLaunch()
        } else if (!Settings.canDrawOverlays(this)) {
            waitingPermission = true
            requestOverlayPermission()
        } else startRequested()
    }

    private fun startRequested() {
        startingAt = android.os.SystemClock.elapsedRealtime()
        ensureNotifications()
        OverlayService.start(this)
        updateLaunch()
    }

    private fun updateLaunch() {
        status.removeCallbacks(refresh)
        refreshStatus()
        val destination = pending
        if (destination != null && PetRuntime.running) {
            pending = null
            when (destination) {
                "start" -> finish()
                "panel", "feed" -> UiActivity.start(this, "panel", destination)
                "chat", "storage", "music" -> UiActivity.start(this, destination)
            }
        } else if (destination != null && !waitingPermission &&
            android.os.SystemClock.elapsedRealtime() - startingAt > PetTiming.START_TIMEOUT_MS) {
            pending = null
            refreshStatus()
            status.text = getString(R.string.home_restart)
        }
        status.postDelayed(refresh, if (pending != null) PetTiming.POLL_ACTIVE_MS else PetTiming.POLL_IDLE_MS)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        recreate()
    }

    private fun applyTheme() {
        colors = PetUiTheme.resolve(this)
        root.setBackgroundColor(colors.bg)
        (root.parent as? ScrollView)?.setBackgroundColor(colors.bg)
        title.setTextColor(if (colors.night) colors.accent else colors.onSurface)
        subtitle.setTextColor(colors.onVariant)
        status.setTextColor(colors.onSurface)
        hint.setTextColor(colors.onVariant)

        paintButton(startBtn, primary = true)
        paintButton(stopBtn, primary = false)
        paintButton(updateBtn, primary = true)
        secondary.forEach { paintButton(it, primary = false) }
    }

    private fun paintButton(btn: Button, primary: Boolean) {
        btn.setTextColor(if (primary) colors.onAccent else colors.onSurface)
        btn.background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(if (primary) this@MainActivity.colors.accent else this@MainActivity.colors.surface2)
            if (!primary) setStroke(dp(1), this@MainActivity.colors.outline)
        }
    }

    private fun autoCheckUpdates() {
        if (checkedThisSession || !Updater.autoCheck(this)) return
        if (System.currentTimeMillis() - Updater.lastCheck(this) < Updater.AUTO_CHECK_INTERVAL_MS) return
        checkedThisSession = true
        Updater.check(this) { info, _ ->
            available = info
            if (info != null) {
                updateBtn.text = getString(R.string.update_banner_fmt, info.versionName)
                updateBtn.visibility = View.VISIBLE
                paintButton(updateBtn, primary = true)
            }
        }
    }

    private fun installFromNotification() {
        val path = intent?.getStringExtra(EXTRA_INSTALL_APK) ?: return
        intent.removeExtra(EXTRA_INSTALL_APK)
        val apk = File(path)
        if (apk.isFile) updateBtn.post { Updater.install(this, apk) }
    }

    private fun refreshStatus() {        val granted = Settings.canDrawOverlays(this)
        val running = PetRuntime.running
        status.text = when {
            running -> getString(R.string.home_status_running)
            pending != null && !waitingPermission -> getString(R.string.home_status_starting)
            granted -> getString(R.string.home_status_stopped)
            else -> getString(R.string.home_status_permission)
        }
        startBtn.text = if (running) getString(R.string.home_open_panel) else getString(R.string.home_start)
        stopBtn.visibility = if (running) View.VISIBLE else View.GONE
    }

    private fun button(label: String, primary: Boolean = false, onClick: () -> Unit): Button {
        val btn = Button(this).apply {
            text = label
            textSize = 15f
            isAllCaps = false
            setOnClickListener { onClick() }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(48)
            ).apply { bottomMargin = dp(10) }
        }
        if (!primary) secondary.add(btn)
        return btn
    }

    private fun requestOverlayPermission() {
        runCatching {
            startActivity(
                Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:$packageName")
                )
            )
        }
    }

    private fun ensureNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), PetRequest.POST_NOTIFICATIONS)
        }
    }
}

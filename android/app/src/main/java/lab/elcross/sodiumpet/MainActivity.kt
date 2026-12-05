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

/** 启动页：检查悬浮窗权限、启动/停止桌宠，外观跟随面板里的主题设置。 */
class MainActivity : AppCompatActivity() {

    private lateinit var root: LinearLayout
    private lateinit var title: TextView
    private lateinit var subtitle: TextView
    private lateinit var status: TextView
    private lateinit var hint: TextView
    private lateinit var startBtn: Button
    private lateinit var stopBtn: Button
    private val secondary = mutableListOf<Button>()
    private var pending: String? = null
    private var waitingPermission = false
    private var startingAt = 0L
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
            text = "小钠 · Na"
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

        startBtn = button("启动桌宠", primary = true) {
            if (PetRuntime.running) go("panel") else go("start")
        }
        root.addView(startBtn)

        stopBtn = button("停止桌宠") {
            OverlayService.stop(this)
            status.postDelayed({ refreshStatus() }, 300)
        }

        root.addView(button("投喂") { go("feed") })
        root.addView(button("聊天") { go("chat") })
        root.addView(button("音乐") { go("music") })
        root.addView(button("资料库") { go("storage") })

        hint = TextView(this).apply {
            text = "拖动移动，轻点摸头，长按菜单。双指可缩放。\n若桌宠被系统清理，允许后台运行可保持在线。"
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

    override fun onResume() {
        super.onResume()
        applyTheme()
        if (waitingPermission) {
            waitingPermission = false
            if (Settings.canDrawOverlays(this)) startRequested() else pending = null
        }
        updateLaunch()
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
            android.os.SystemClock.elapsedRealtime() - startingAt > 15000) {
            pending = null
            refreshStatus()
            status.text = "启动未完成，可以重新启动"
        }
        status.postDelayed(refresh, if (pending != null) 150L else 1000L)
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

    private fun refreshStatus() {
        val granted = Settings.canDrawOverlays(this)
        val running = PetRuntime.running
        status.text = when {
            running -> "桌宠运行中"
            pending != null && !waitingPermission -> "正在唤醒桌宠…"
            granted -> "桌宠已停止"
            else -> "首次启动需要允许悬浮显示"
        }
        startBtn.text = if (running) "打开面板" else "启动桌宠"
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
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
        }
    }
}

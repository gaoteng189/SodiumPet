package lab.elcross.sodiumpet

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * 菜单是悬浮窗（TYPE_APPLICATION_OVERLAY），加在桌宠之后，位于桌宠之上。
 * 半透明背景铺满屏幕：点空白处或按返回键关闭。
 */
@SuppressLint("ViewConstructor")
class MenuOverlayView(
    context: Context,
    private val service: OverlayService,
    private val colors: PetColors,
    private val onClose: () -> Unit
) : FrameLayout(context) {

    private val openedAt = android.os.SystemClock.uptimeMillis()

    init {
        setBackgroundColor(0x66000000)
        isClickable = true
        setOnClickListener {
            // 长按弹菜单的那一次抬手可能被当成点击，刚打开的 400ms 内不响应空白处关闭
            if (android.os.SystemClock.uptimeMillis() - openedAt > 400) onClose()
        }
        isFocusableInTouchMode = true

        val content = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(14))
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(withAlpha(this@MenuOverlayView.colors.surface, 0xF5))
            }
            isClickable = true
        }

        content.addView(TextView(context).apply {
            text = context.getString(R.string.menu_title)
            setTextColor(colors.onVariant)
            textSize = 12f
            letterSpacing = 0.08f
            setPadding(dp(8), dp(2), dp(8), dp(10))
        })

        item(content, context.getString(R.string.menu_chat)) { act { service.openUi("chat", "", "") } }
        item(content, context.getString(R.string.menu_music)) { act { service.openUi("music", "", "") } }
        item(content, context.getString(R.string.menu_feed)) { act { service.openUi("panel", "feed", "") } }
        item(content, context.getString(R.string.menu_interact)) { act { service.openUi("panel", "interact", "") } }
        item(content, context.getString(R.string.menu_panel)) { act { service.openUi("panel", "panel", "") } }
        item(content, context.getString(R.string.menu_hide_pet)) { act { service.toggleVisibility() } }
        divider(content)
        val more = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        item(content, context.getString(R.string.menu_more)) {
            more.visibility = if (more.visibility == View.GONE) View.VISIBLE else View.GONE
        }
        content.addView(more)
        item(more, context.getString(R.string.menu_scale_up)) { act { service.adjustScale(0.1f) } }
        item(more, context.getString(R.string.menu_scale_down)) { act { service.adjustScale(-0.1f) } }
        item(more, context.getString(R.string.menu_lyric)) { act { service.toggleLyric() } }
        item(more, context.getString(R.string.menu_shop)) { act { service.openUi("panel", "shop", "") } }
        item(more, context.getString(R.string.menu_settings)) { act { service.openUi("panel", "settings", "") } }
        item(more, context.getString(R.string.menu_library)) { act { service.openUi("storage", "", "") } }
        item(more, context.getString(R.string.menu_editor)) { act { service.openUi("editor", "items", "") } }
        item(more, context.getString(R.string.menu_mods)) { act { service.openUi("mods", "", "") } }
        item(more, context.getString(R.string.menu_sleep_wake)) { act { service.say(NativeGame.action("sleep")) } }
        item(more, context.getString(R.string.menu_cancel_job)) { act { service.say(NativeGame.action("canceljob")) } }
        item(more, context.getString(R.string.menu_quit)) { act { service.quitApp() } }

        val scroll = ScrollView(context).apply {
            isFillViewport = false
            addView(
                content,
                ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            )
        }
        addView(
            scroll,
            LayoutParams(dp(240), LayoutParams.WRAP_CONTENT).apply { gravity = Gravity.CENTER }
        )
    }

    fun focusMenu() {
        requestFocus()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) {
            onClose()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun act(block: () -> Unit) {
        android.util.Log.i("PetMenu", "item click")
        onClose()
        runCatching(block).onFailure { android.util.Log.e("PetMenu", "item failed", it) }
    }

    private fun item(parent: LinearLayout, label: String, action: () -> Unit) {
        parent.addView(TextView(context).apply {
            text = label
            setTextColor(colors.onSurface)
            minHeight = dp(46)
            gravity = Gravity.CENTER_VERTICAL
            textSize = 15f
            setPadding(dp(10), dp(11), dp(10), dp(11))
            isClickable = true
            setOnClickListener { action() }
        }, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))
    }

    private fun divider(parent: LinearLayout) {
        parent.addView(View(context).apply { setBackgroundColor(colors.outline) }, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(1)
        ).apply { topMargin = dp(6); bottomMargin = dp(6) })
    }

    private fun withAlpha(color: Int, alpha: Int): Int =
        (alpha shl 24) or (color and 0x00FFFFFF)

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}

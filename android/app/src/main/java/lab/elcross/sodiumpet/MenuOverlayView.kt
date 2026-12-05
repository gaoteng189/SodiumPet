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
            text = "菜单"
            setTextColor(colors.onVariant)
            textSize = 12f
            letterSpacing = 0.08f
            setPadding(dp(8), dp(2), dp(8), dp(10))
        })

        item(content, "聊天") { act { service.openUi("chat", "", "") } }
        item(content, "音乐") { act { service.openUi("music", "", "") } }
        item(content, "投喂") { act { service.openUi("panel", "feed", "") } }
        item(content, "互动") { act { service.openUi("panel", "interact", "") } }
        item(content, "面板") { act { service.openUi("panel", "panel", "") } }
        item(content, "收起桌宠") { act { service.toggleVisibility() } }
        divider(content)
        val more = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        item(content, "更多操作") {
            more.visibility = if (more.visibility == View.GONE) View.VISIBLE else View.GONE
        }
        content.addView(more)
        item(more, "放大一点") { act { service.adjustScale(0.1f) } }
        item(more, "缩小一点") { act { service.adjustScale(-0.1f) } }
        item(more, "歌词浮窗") { act { service.toggleLyric() } }
        item(more, "商店") { act { service.openUi("panel", "shop", "") } }
        item(more, "设置") { act { service.openUi("panel", "settings", "") } }
        item(more, "资料库") { act { service.openUi("storage", "", "") } }
        item(more, "编辑模式") { act { service.openUi("editor", "items", "") } }
        item(more, "MOD") { act { service.openUi("mods", "", "") } }
        item(more, "睡觉 / 叫醒") { act { service.say(NativeGame.action("sleep")) } }
        item(more, "取消当前活动") { act { service.say(NativeGame.action("canceljob")) } }
        item(more, "退出") { act { service.quitApp() } }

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

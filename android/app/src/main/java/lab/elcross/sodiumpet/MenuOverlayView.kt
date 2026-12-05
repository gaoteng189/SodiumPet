package lab.elcross.sodiumpet

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** 紧贴桌宠显示的菜单卡片。容器的尺寸和位置由 [OverlayService] 控制。 */
@SuppressLint("ViewConstructor")
class MenuOverlayView(
    context: Context,
    private val service: OverlayService,
    private val colors: PetColors,
    private val onClose: () -> Unit
) : ScrollView(context) {

    init {
        background = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat()
            setColor(this@MenuOverlayView.colors.surface)
            setStroke(dp(1), this@MenuOverlayView.colors.outline)
        }
        clipToOutline = true
        isFocusableInTouchMode = true
        val content = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(6), dp(4), dp(6), dp(4))
        }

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
        item(content, "更多操作") { toggle ->
            val expand = more.visibility == View.GONE
            more.visibility = if (expand) View.VISIBLE else View.GONE
            toggle.text = if (expand) "收起更多操作" else "更多操作"
            if (expand) post { smoothScrollTo(0, toggle.top) }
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

        addView(content, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }

    fun focusMenu() {
        requestFocus()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) onClose()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun act(block: () -> Unit) {
        android.util.Log.i("PetMenu", "item click")
        onClose()
        runCatching(block).onFailure { android.util.Log.e("PetMenu", "item failed", it) }
    }

    private fun item(parent: LinearLayout, label: String, action: (TextView) -> Unit) {
        parent.addView(TextView(context).apply {
            text = label
            setTextColor(colors.onSurface)
            minHeight = dp(48)
            gravity = Gravity.CENTER_VERTICAL
            textSize = 15f
            setPadding(dp(10), dp(11), dp(10), dp(11))
            isClickable = true
            isFocusable = true
            background = RippleDrawable(
                ColorStateList.valueOf(withAlpha(colors.accent, 0x38)),
                null,
                GradientDrawable().apply {
                    setColor(android.graphics.Color.WHITE)
                    cornerRadius = dp(10).toFloat()
                }
            )
            setOnClickListener { action(this) }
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

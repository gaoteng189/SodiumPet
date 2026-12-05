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
        item(content, context.getString(R.string.menu_more)) { toggle ->
            val expand = more.visibility == View.GONE
            more.visibility = if (expand) View.VISIBLE else View.GONE
            toggle.text = context.getString(if (expand) R.string.menu_more_collapse else R.string.menu_more)
            if (expand) post { smoothScrollTo(0, toggle.top) }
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

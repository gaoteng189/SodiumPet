package lab.elcross.sodiumpet

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs

/**
 * 歌词浮窗：显示当前歌词或曲名。拖动移动，点击暂停/继续，右侧 ✕ 关闭。
 */
@SuppressLint("ViewConstructor")
class LyricOverlayView(
    context: Context,
    private val onClose: () -> Unit,
    private val onTap: () -> Unit,
    private val onDrag: (dx: Int, dy: Int, finished: Boolean) -> Unit
) : FrameLayout(context) {

    private val label = TextView(context).apply {
        textSize = 20f
        gravity = Gravity.CENTER_VERTICAL
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
    }
    private val close = TextView(context).apply {
        text = "✕"
        textSize = 14f
        gravity = Gravity.CENTER
        isClickable = true
        isFocusable = true
        contentDescription = context.getString(R.string.lyric_close_desc)
        setOnClickListener { onClose() }
    }
    private val pill = GradientDrawable()
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private var downX = 0f
    private var downY = 0f
    private var lastX = 0f
    private var lastY = 0f
    private var moved = false

    init {
        isClickable = true
        isFocusable = true
        setOnClickListener { onTap() }
        label.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        setPadding(dp(14), dp(5), dp(6), dp(5))
        background = pill
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(label, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f))
            addView(close, LinearLayout.LayoutParams(dp(48), dp(48)))
        }
        addView(row, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT
        ))
    }

    fun applyStyle(background: Int, textColor: Int, outline: Int, sizeSp: Float) {
        pill.cornerRadius = dp(18).toFloat()
        pill.setColor(background)
        label.setTextColor(textColor)
        label.textSize = sizeSp.coerceIn(12f, 32f)
        label.setShadowLayer(4f, 0f, 1f, outline)
        close.setTextColor(withAlpha(textColor, 0xCC))
        setBackground(pill)
    }

    fun setLine(text: String) {
        if (label.text?.toString() != text) {
            label.text = text
            contentDescription = "$text，暂停或继续播放"
        }
    }

    val preferredHeight: Int
        get() = maxOf(dp(48), label.paint.fontMetricsInt.run { bottom - top }) + paddingTop + paddingBottom

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.rawX
                downY = event.rawY
                lastX = downX
                lastY = downY
                moved = false
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                val dx = event.rawX - lastX
                val dy = event.rawY - lastY
                if (!moved && (abs(event.rawX - downX) > slop || abs(event.rawY - downY) > slop)) moved = true
                if (moved) {
                    lastX = event.rawX
                    lastY = event.rawY
                    onDrag(dx.toInt(), dy.toInt(), false)
                }
                return true
            }
            MotionEvent.ACTION_UP -> {
                if (moved) onDrag(0, 0, true) else performClick()
                return true
            }
            MotionEvent.ACTION_CANCEL -> {
                if (moved) onDrag(0, 0, true)
                return true
            }
        }
        return super.onTouchEvent(event)
    }

    private fun withAlpha(color: Int, alpha: Int): Int = (alpha shl 24) or (color and 0x00FFFFFF)

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}

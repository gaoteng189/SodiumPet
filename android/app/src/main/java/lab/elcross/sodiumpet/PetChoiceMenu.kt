package lab.elcross.sodiumpet

import android.app.Activity
import android.app.Dialog
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.Window
import android.view.accessibility.AccessibilityNodeInfo
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.roundToInt

/** 自绘弹层的句柄：需要边下边更新进度时，用它的 `message` / `progress` 改内容。 */
internal class PetChoiceSheet(val dialog: Dialog, val message: TextView?, val progress: ProgressBar?) {
    fun dismiss() {
        if (dialog.isShowing) dialog.dismiss()
    }
}

/** A themed sheet shared by action menus, single-choice pickers and read-only lists. */
internal object PetChoiceMenu {
    fun show(
        activity: Activity,
        title: String,
        items: List<String>,
        selected: Int? = null,
        confirmLabel: String? = null,
        message: String? = null,
        progress: Boolean = false,
        cancelable: Boolean = true,
        onPick: ((Int) -> Unit)? = null
    ): PetChoiceSheet {
        val colors = PetUiTheme.resolve(activity)
        fun dp(value: Int) = (activity.resources.displayMetrics.density * value).roundToInt()
        fun shape(color: Int, radius: Int) = GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
        }
        fun feedback(color: Int) = RippleDrawable(
            ColorStateList.valueOf(ColorUtils.setAlphaComponent(colors.onSurface, 36)),
            shape(color, 12), shape(Color.WHITE, 12)
        )

        val dialog = Dialog(activity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        val window = requireNotNull(dialog.window)
        window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        window.setDimAmount(0.44f)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (android.os.Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false

        val root = FrameLayout(activity).apply {
            setOnClickListener { if (cancelable) dialog.cancel() }
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
                or WindowInsetsCompat.Type.ime())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        val sheet = object : LinearLayout(activity) {
            override fun onMeasure(widthSpec: Int, heightSpec: Int) {
                val width = minOf(MeasureSpec.getSize(widthSpec), dp(480))
                val height = (MeasureSpec.getSize(heightSpec) * 0.82f).roundToInt()
                super.onMeasure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(height, MeasureSpec.AT_MOST))
            }
        }.apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(6), dp(10), dp(10))
            background = shape(colors.surface, 22).apply { setStroke(dp(1), colors.outline) }
            clipToOutline = true
            elevation = dp(8).toFloat()
            isClickable = true
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        ViewCompat.setAccessibilityPaneTitle(sheet, title)
        root.addView(sheet, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply {
            setMargins(dp(12), dp(8), dp(12), dp(12))
        })
        val header = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
        sheet.addView(header)
        val heading = TextView(activity).apply {
            text = title
            textSize = 19f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(colors.onSurface)
            setPaddingRelative(dp(12), dp(10), dp(4), dp(10))
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        ViewCompat.setAccessibilityHeading(heading, true)
        header.addView(heading, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        if (cancelable) header.addView(object : View(activity) {
            private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = colors.onVariant
                strokeWidth = dp(2).toFloat()
                strokeCap = Paint.Cap.ROUND
            }
            override fun onDraw(canvas: Canvas) {
                val cx = width / 2f
                val cy = height / 2f
                val d = dp(6)
                canvas.drawLine(cx - d, cy - d, cx + d, cy + d, paint)
                canvas.drawLine(cx - d, cy + d, cx + d, cy - d, paint)
            }
            override fun getAccessibilityClassName(): CharSequence = "android.widget.Button"
        }.apply {
            contentDescription = activity.getString(R.string.action_close)
            background = feedback(Color.TRANSPARENT)
            isFocusable = true
            setOnClickListener { dialog.cancel() }
        }, LinearLayout.LayoutParams(dp(48), dp(48)))

        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), 0, dp(14), dp(6))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        val messageView = message?.takeIf { it.isNotBlank() }?.let { text ->
            TextView(activity).apply {
                this.text = text
                textSize = 14f
                setTextColor(colors.onVariant)
                setLineSpacing(dp(3).toFloat(), 1f)
                setPadding(0, 0, 0, dp(8))
                content.addView(this, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            }
        }
        val progressView = if (progress) {
            ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
                max = 100
                progressTintList = ColorStateList.valueOf(colors.accent)
                contentDescription = title
                content.addView(this, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { bottomMargin = dp(6) })
            }
        } else null
        if (content.childCount > 0) sheet.addView(content)

        val rows = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(activity).apply { addView(rows) }
        sheet.addView(scroll, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, 1f))
        var choice = selected?.takeIf { it in items.indices }
        var confirm: TextView? = null
        val activeColor = ColorUtils.blendARGB(colors.surface, colors.accent, if (colors.night) 0.20f else 0.16f)
        fun mark(row: View, active: Boolean) {
            row.isSelected = active
            row.background = feedback(if (active) activeColor else Color.TRANSPARENT)
        }
        for ((index, label) in items.withIndex()) {
            val row = object : TextView(activity) {
                private val tick = Path()
                private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = colors.onSurface
                    style = Paint.Style.STROKE
                    strokeWidth = dp(2).toFloat()
                    strokeCap = Paint.Cap.ROUND
                    strokeJoin = Paint.Join.ROUND
                }
                override fun onDraw(canvas: Canvas) {
                    super.onDraw(canvas)
                    if (!isSelected) return
                    val x = if (layoutDirection == View.LAYOUT_DIRECTION_RTL) dp(22).toFloat() else width - dp(22).toFloat()
                    val y = height / 2f
                    tick.reset()
                    tick.moveTo(x - dp(6), y)
                    tick.lineTo(x - dp(2), y + dp(4))
                    tick.lineTo(x + dp(6), y - dp(5))
                    canvas.drawPath(tick, pen)
                }
                override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
                    super.onInitializeAccessibilityNodeInfo(info)
                    if (selected != null) {
                        info.className = "android.widget.RadioButton"
                        info.isCheckable = true
                        info.isChecked = isSelected
                    } else if (onPick != null) info.className = "android.widget.Button"
                }
            }.apply {
                text = label
                textSize = 16f
                setTextColor(colors.onSurface)
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                minHeight = dp(48)
                setPaddingRelative(dp(14), dp(10), dp(if (selected != null) 44 else 14), dp(10))
            }
            if (onPick != null) {
                mark(row, choice == index)
                row.isFocusable = true
                row.setOnClickListener {
                    if (confirmLabel == null) {
                        dialog.dismiss()
                        onPick(index)
                    } else {
                        choice?.let { mark(rows.getChildAt(it), false) }
                        choice = index
                        mark(row, true)
                        confirm?.isEnabled = true
                    }
                }
            }
            rows.addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        }
        if (confirmLabel != null && onPick != null) {
            confirm = TextView(activity).apply {
                text = confirmLabel
                textSize = 16f
                gravity = Gravity.CENTER
                minHeight = dp(48)
                setTextColor(colors.onAccent)
                background = feedback(colors.accent)
                isFocusable = true
                isEnabled = choice != null
                setOnClickListener {
                    choice?.let { index -> dialog.dismiss(); onPick(index) }
                }
            }
            sheet.addView(confirm, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(8) })
        }
        dialog.setContentView(root)
        dialog.setCancelable(cancelable)
        window.setLayout(MATCH_PARENT, MATCH_PARENT)
        dialog.show()
        choice?.let { index -> scroll.post {
            val row = rows.getChildAt(index)
            scroll.scrollTo(0, (row.top - (scroll.height - row.height) / 2).coerceAtLeast(0))
        } }
        sheet.translationY = dp(16).toFloat()
        sheet.alpha = 0f
        sheet.animate().alpha(1f).translationY(0f).setDuration(160).setInterpolator(DecelerateInterpolator()).start()
        return PetChoiceSheet(dialog, messageView, progressView)
    }
}

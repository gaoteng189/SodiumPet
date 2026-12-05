package lab.elcross.sodiumpet

import android.app.Activity
import android.app.Dialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.Window
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.roundToInt

/**
 * 自绘取色器：预览 + 十六进制输入 + 色相/饱和度/亮度/不透明度滑块 + 预设色块。
 * 外观与交互和 PetChoiceMenu 保持一致，不使用系统 AlertDialog。
 */
internal object PetColorPicker {
    private val PRESETS = listOf(
        0xFFFFFFFF.toInt(), 0xFF000000.toInt(), 0xFFFFD54A.toInt(), 0xFF6FC8FF.toInt(),
        0xFFFF8FB1.toInt(), 0xFF8EF0B0.toInt(), 0xFFFF9F43.toInt(), 0xFFB388FF.toInt(),
    )

    fun show(activity: Activity, title: String, initial: String?, onPick: (String) -> Unit) {
        val colors = PetUiTheme.resolve(activity)
        fun dp(value: Int) = (activity.resources.displayMetrics.density * value).roundToInt()
        fun shape(color: Int, radius: Int) = GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
        }
        fun feedback(background: Int) = RippleDrawable(
            ColorStateList.valueOf(ColorUtils.setAlphaComponent(colors.onSurface, 36)),
            shape(background, 12), shape(Color.WHITE, 12)
        )

        val dialog = Dialog(activity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        val window = requireNotNull(dialog.window)
        window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        window.setDimAmount(0.44f)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

        val root = FrameLayout(activity).apply {
            setOnClickListener { dialog.cancel() }
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        val card = object : LinearLayout(activity) {
            override fun onMeasure(widthSpec: Int, heightSpec: Int) {
                val width = minOf(MeasureSpec.getSize(widthSpec), dp(480))
                super.onMeasure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), heightSpec)
            }
        }.apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(10), dp(16), dp(14))
            background = shape(colors.surface, 22).apply { setStroke(dp(1), colors.outline) }
            isClickable = true
            elevation = dp(8).toFloat()
        }
        ViewCompat.setAccessibilityPaneTitle(card, title)
        root.addView(card, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
            .apply { setMargins(dp(12), dp(8), dp(12), dp(12)) })

        card.addView(TextView(activity).apply {
            text = title
            textSize = 19f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(colors.onSurface)
            setPadding(0, dp(6), 0, dp(10))
        })

        val body = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        card.addView(ScrollView(activity).apply { addView(body) }, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))

        val preview = TextView(activity).apply {
            gravity = Gravity.CENTER
            textSize = 14f
            minHeight = dp(56)
        }
        body.addView(preview, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))

        val hex = EditText(activity).apply {
            textSize = 15f
            setSingleLine()
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            hint = activity.getString(R.string.editor_color_hex)
            setTextColor(colors.onSurface)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = shape(colors.surface2, 12)
        }
        body.addView(hex, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply {
            topMargin = dp(10)
            bottomMargin = dp(4)
        })

        var color = parseCssColor(initial) ?: 0xFFFFFFFF.toInt()
        var syncing = false
        lateinit var hueBar: SeekBar
        lateinit var satBar: SeekBar
        lateinit var valueBar: SeekBar
        lateinit var alphaBar: SeekBar

        fun baseHsv(): FloatArray {
            val hsv = FloatArray(3)
            Color.colorToHSV(Color.rgb(Color.red(color), Color.green(color), Color.blue(color)), hsv)
            return hsv
        }

        fun refresh() {
            syncing = true
            val hsv = baseHsv()
            hueBar.progress = hsv[0].roundToInt().coerceIn(0, 360)
            satBar.progress = (hsv[1] * 100).roundToInt().coerceIn(0, 100)
            valueBar.progress = (hsv[2] * 100).roundToInt().coerceIn(0, 100)
            alphaBar.progress = (Color.alpha(color) * 100 / 255)
            val css = formatCssColor(color)
            preview.background = shape(color, 14).apply { setStroke(dp(1), colors.outline) }
            preview.text = css
            preview.setTextColor(
                if (Color.luminance(ColorUtils.compositeColors(color, colors.bg)) > 0.35f) 0xFF16181D.toInt() else Color.WHITE
            )
            if (!hex.hasFocus() && hex.text.toString() != css) hex.setText(css)
            syncing = false
        }

        fun fromSliders() {
            color = Color.HSVToColor(
                alphaBar.progress * 255 / 100,
                floatArrayOf(hueBar.progress.toFloat(), satBar.progress / 100f, valueBar.progress / 100f)
            )
            refresh()
        }

        fun addSlider(label: String, maximum: Int, initialProgress: () -> Int, onChange: () -> Unit): SeekBar {
            body.addView(TextView(activity).apply {
                text = label
                textSize = 13f
                setTextColor(colors.onVariant)
                setPadding(0, dp(10), 0, dp(2))
            })
            val bar = SeekBar(activity).apply {
                max = maximum
                progress = initialProgress()
                contentDescription = label
                progressTintList = ColorStateList.valueOf(colors.accent)
                thumbTintList = ColorStateList.valueOf(colors.accent)
            }
            body.addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                    if (fromUser && !syncing) onChange()
                }

                override fun onStartTrackingTouch(bar: SeekBar) {}
                override fun onStopTrackingTouch(bar: SeekBar) {}
            })
            return bar
        }

        hueBar = addSlider(activity.getString(R.string.editor_color_hue), 360, { baseHsv()[0].roundToInt().coerceIn(0, 360) }) { fromSliders() }
        satBar = addSlider(activity.getString(R.string.editor_color_saturation), 100, { (baseHsv()[1] * 100).roundToInt().coerceIn(0, 100) }) { fromSliders() }
        valueBar = addSlider(activity.getString(R.string.editor_color_brightness), 100, { (baseHsv()[2] * 100).roundToInt().coerceIn(0, 100) }) { fromSliders() }
        alphaBar = addSlider(activity.getString(R.string.editor_color_alpha), 100, { Color.alpha(color) * 100 / 255 }) { fromSliders() }

        hex.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (syncing) return
                val text = s?.toString().orEmpty().trim()
                if (text.length < 4) return
                val parsed = parseCssColor(text) ?: return
                color = parsed
                refresh()
            }
        })

        body.addView(TextView(activity).apply {
            text = activity.getString(R.string.editor_color_presets)
            textSize = 13f
            setTextColor(colors.onVariant)
            setPadding(0, dp(14), 0, dp(6))
        })
        val presetRow = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        body.addView(presetRow, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        for (preset in PRESETS) {
            val cell = FrameLayout(activity).apply {
                contentDescription = formatCssColor(preset)
                isFocusable = true
                background = feedback(Color.TRANSPARENT)
                setOnClickListener {
                    color = preset
                    refresh()
                }
            }
            cell.addView(ImageView(activity).apply {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(preset)
                    setStroke(dp(1), colors.outline)
                }
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }, FrameLayout.LayoutParams(dp(30), dp(30), Gravity.CENTER))
            presetRow.addView(cell, LinearLayout.LayoutParams(0, dp(44), 1f))
        }

        val actions = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            setPadding(0, dp(12), 0, 0)
        }
        card.addView(actions)
        actions.addView(TextView(activity).apply {
            text = activity.getString(R.string.action_cancel)
            textSize = 15f
            gravity = Gravity.CENTER
            setTextColor(colors.onVariant)
            isFocusable = true
            background = feedback(Color.TRANSPARENT)
            setOnClickListener { dialog.cancel() }
        }, LinearLayout.LayoutParams(dp(96), dp(46)))
        actions.addView(TextView(activity).apply {
            text = activity.getString(R.string.action_save)
            textSize = 15f
            gravity = Gravity.CENTER
            setTextColor(colors.onAccent)
            isFocusable = true
            background = feedback(colors.accent)
            setOnClickListener {
                dialog.dismiss()
                onPick(formatCssColor(color))
            }
        }, LinearLayout.LayoutParams(dp(112), dp(46)).apply { marginStart = dp(8) })

        refresh()
        dialog.setContentView(root)
        window.setLayout(MATCH_PARENT, MATCH_PARENT)
        dialog.show()
        card.translationY = dp(16).toFloat()
        card.alpha = 0f
        card.animate().alpha(1f).translationY(0f).setDuration(160).start()
    }
}

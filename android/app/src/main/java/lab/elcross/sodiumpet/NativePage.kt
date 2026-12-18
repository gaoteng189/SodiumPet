package lab.elcross.sodiumpet

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

class NativePage(val context: Context, val body: LinearLayout, val colors: PetColors) {
    fun dp(value: Int) = (value * context.resources.displayMetrics.density).roundToInt()

    fun title(text: String) = label(text, 23f, true, 12)
    fun section(label: String) = label(label, 17f, true, 16)
    fun text(text: String) = label(text, 15f, false, 8)

    private fun label(value: String, size: Float, bold: Boolean, top: Int) = TextView(context).apply {
        text = value
        textSize = size
        setTextColor(if (bold) colors.onSurface else colors.onVariant)
        if (bold) setTypeface(typeface, Typeface.BOLD)
        setPadding(0, dp(top), 0, dp(6))
        body.addView(this)
    }

    fun button(label: String, onClick: () -> Unit) = button(label).apply {
        setOnClickListener { onClick() }
    }

    fun button(label: String) = Button(context).apply {
        text = label
        isAllCaps = false
        gravity = Gravity.START or Gravity.CENTER_VERTICAL
        minHeight = dp(48)
        setPadding(dp(16), dp(8), dp(16), dp(8))
        setTextColor(colors.onSurface)
        textSize = 15f
        background = RippleDrawable(ColorStateList.valueOf(colors.accent and 0x00ffffff or 0x24000000),
            GradientDrawable().apply { setColor(this@NativePage.colors.surface2); cornerRadius = dp(12).toFloat() }, null)
        body.addView(this, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(6) })
    }
}

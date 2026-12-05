package lab.elcross.sodiumpet

import android.graphics.Color
import java.util.Locale
import kotlin.math.roundToInt

/** 解析设置里的颜色：支持 #RGB / #RRGGBB / #AARRGGBB / rgb() / rgba() */
internal fun parseCssColor(raw: String?, fallback: Int): Int = parseCssColor(raw) ?: fallback

internal fun parseCssColor(raw: String?): Int? {
    val text = raw?.trim().orEmpty()
    if (text.startsWith("#")) {
        val expanded = if (text.length == 4) "#" + text.drop(1).map { "$it$it" }.joinToString("") else text
        return runCatching { Color.parseColor(expanded) }.getOrNull()
    }
    val match = Regex("(rgb|rgba)\\(([^)]+)\\)", RegexOption.IGNORE_CASE).matchEntire(text) ?: return null
    val parts = match.groupValues[2].split(",").map { it.trim().toFloatOrNull()?.takeIf(Float::isFinite) ?: return null }
    if (parts.size != match.groupValues[1].length) return null
    val (red, green, blue) = parts.take(3).map { it.coerceIn(0f, 255f).roundToInt() }
    val alpha = ((parts.getOrNull(3) ?: 1f).coerceIn(0f, 1f) * 255).roundToInt()
    return Color.argb(alpha, red, green, blue)
}

/** 写回设置时统一成 #rrggbb 或 rgba()，与桌面版的配置格式一致 */
internal fun formatCssColor(color: Int): String {
    val red = Color.red(color)
    val green = Color.green(color)
    val blue = Color.blue(color)
    val alpha = Color.alpha(color)
    if (alpha >= 255) return String.format(Locale.ROOT, "#%02x%02x%02x", red, green, blue)
    return String.format(Locale.ROOT, "rgba(%d,%d,%d,%.3f)", red, green, blue, alpha / 255f)
}

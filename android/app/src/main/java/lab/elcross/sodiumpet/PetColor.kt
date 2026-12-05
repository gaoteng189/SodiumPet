package lab.elcross.sodiumpet

import android.graphics.Color
import java.util.Locale

/** 解析设置里的颜色：支持 #RGB / #RRGGBB / #AARRGGBB / rgb() / rgba() */
internal fun parseCssColor(raw: String?, fallback: Int): Int {
    val text = raw?.trim().orEmpty()
    if (text.isEmpty()) return fallback
    if (text.startsWith("#")) {
        return runCatching { Color.parseColor(text) }.getOrDefault(fallback)
    }
    val match = Regex("rgba?\\(([^)]+)\\)", RegexOption.IGNORE_CASE).find(text) ?: return fallback
    val parts = match.groupValues[1].split(",").map { it.trim() }
    if (parts.size < 3) return fallback
    val red = parts[0].toFloatOrNull()?.coerceIn(0f, 255f)?.toInt() ?: return fallback
    val green = parts[1].toFloatOrNull()?.coerceIn(0f, 255f)?.toInt() ?: return fallback
    val blue = parts[2].toFloatOrNull()?.coerceIn(0f, 255f)?.toInt() ?: return fallback
    val alpha = if (parts.size > 3) {
        (parts[3].toFloatOrNull()?.coerceIn(0f, 1f) ?: 1f).let { (it * 255).toInt() }
    } else 255
    return Color.argb(alpha, red, green, blue)
}

/** 写回设置时统一成 #rrggbb 或 rgba()，与桌面版的配置格式一致 */
internal fun formatCssColor(color: Int): String {
    val red = Color.red(color)
    val green = Color.green(color)
    val blue = Color.blue(color)
    val alpha = Color.alpha(color)
    if (alpha >= 255) return String.format(Locale.ROOT, "#%02x%02x%02x", red, green, blue)
    return String.format(Locale.ROOT, "rgba(%d,%d,%d,%.2f)", red, green, blue, alpha / 255f)
}

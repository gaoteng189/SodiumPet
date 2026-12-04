package lab.elcross.sodiumpet

import android.content.Context
import android.graphics.Color

/** 与渲染层 theme-m3.css 对齐的原生配色，供启动页与悬浮菜单使用。 */
data class PetColors(
    val night: Boolean,
    val bg: Int,
    val surface: Int,
    val surface2: Int,
    val onSurface: Int,
    val onVariant: Int,
    val outline: Int,
    val accent: Int,
    val onAccent: Int
)

object PetUiTheme {

    fun resolve(context: Context): PetColors {
        val cfg = NativeGame.config
        val night = cfg.optString("theme", "night") != "day"
        val accent = runCatching { Color.parseColor(cfg.optString("accent", "#ffd54a")) }
            .getOrDefault(0xFFFFD54A.toInt())
        val onAccent = if (Color.luminance(accent) > 0.18f) 0xFF16181D.toInt() else Color.WHITE
        return if (night) PetColors(
            true,
            0xFF0D1017.toInt(), 0xFF151B26.toInt(), 0xFF1C2433.toInt(),
            0xFFE8EDF7.toInt(), 0xFF8B96AB.toInt(), 0xFF2A3446.toInt(),
            accent, onAccent
        ) else PetColors(
            false,
            0xFFEEF2F8.toInt(), Color.WHITE, 0xFFE3E9F3.toInt(),
            0xFF1B2434.toInt(), 0xFF55627A.toInt(), 0xFFD5DEEB.toInt(),
            accent, onAccent
        )
    }
}

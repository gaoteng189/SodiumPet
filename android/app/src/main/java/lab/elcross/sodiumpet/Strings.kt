package lab.elcross.sodiumpet

import android.content.Context
import androidx.annotation.StringRes

/** 取字符串资源；带占位符时传参，等价于 `getString(id, *args)`。 */
internal fun Context.s(@StringRes id: Int, vararg args: Any): String =
    if (args.isEmpty()) getString(id) else getString(id, *args)

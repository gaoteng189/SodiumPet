package lab.elcross.sodiumpet

import android.content.Context
import com.live2d.sdk.cubism.framework.CubismFramework
import com.live2d.sdk.cubism.framework.model.CubismUserModel
import com.live2d.sdk.cubism.framework.rendering.android.CubismRendererAndroid

/** R1 embeds its shaders and uses the current GL viewport. */
@Suppress("UNUSED_PARAMETER")
internal open class CubismApi : CubismUserModel() {
    fun resize(width: Int, height: Int) = Unit
    protected fun createRendererForSize(width: Int, height: Int) = CubismRendererAndroid.create() as CubismRendererAndroid
    protected fun releaseModel() = delete()
    companion object {
        fun options(context: Context) = CubismFramework.Option()
    }
}

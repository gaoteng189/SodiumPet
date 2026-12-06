package lab.elcross.sodiumpet

import android.content.Context
import com.live2d.sdk.cubism.framework.CubismFramework
import com.live2d.sdk.cubism.framework.ICubismLoadFileFunction
import com.live2d.sdk.cubism.framework.model.CubismUserModel
import com.live2d.sdk.cubism.framework.rendering.android.CubismRendererAndroid

internal open class CubismApi : CubismUserModel() {
    fun resize(width: Int, height: Int) = setRenderTargetSize(width, height)
    protected fun createRendererForSize(width: Int, height: Int) = CubismRendererAndroid.create(width, height) as CubismRendererAndroid
    protected fun releaseModel() { deleteRenderer(); delete() }
    companion object {
        fun options(context: Context) = CubismFramework.Option().apply {
            loadFileFunction = ICubismLoadFileFunction { path -> context.assets.open(path.trimStart('/')).use { it.readBytes() } }
        }
    }
}

package lab.elcross.sodiumpet

import android.opengl.GLSurfaceView

internal interface PetAvatarRenderer : GLSurfaceView.Renderer {
    fun select(id: String)
    fun motion(name: String)
    fun expression(name: String?)
    fun lookAt(x: Float, y: Float)
    fun release()
}

package lab.elcross.sodiumpet

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.PixelFormat
import android.opengl.GLSurfaceView
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONObject
import java.io.File

internal class AvatarFiles(private val context: Context, skinId: String) {
    private val path = "skins/$skinId"
    private val folder = File(context.filesDir, "pet/$path").canonicalFile
    init { require(skinId.isNotBlank() && !skinId.contains('/') && !skinId.contains('\\') && skinId != ".." && skinId != ".") }
    fun bytes(relative: String): ByteArray {
        val file = File(folder, relative).canonicalFile
        require(file.path.startsWith(folder.path + File.separator) && !relative.startsWith('/'))
        return if (file.isFile) file.readBytes() else context.assets.open("$path/$relative").use { it.readBytes() }
    }
    fun json(relative: String) = JSONObject(String(bytes(relative), Charsets.UTF_8))
}

class NativeAvatarView(context: Context) : FrameLayout(context) {
    private val surface = GLSurfaceView(context)
    private val imageAvatar = NativeImageAvatar(context)
    private val notice = TextView(context)
    private var skin = ""
    private var disposed = false
    private val renderer = NativeAvatarRenderer(context.applicationContext) { error ->
        post {
            if (imageAvatar.visibility != VISIBLE) showError(error)
        }
    }

    init {
        surface.setEGLContextClientVersion(2)
        surface.setEGLConfigChooser(8, 8, 8, 8, 16, 0)
        surface.holder.setFormat(PixelFormat.TRANSLUCENT)
        // Keep Live2D below sibling views so the character's menu can draw over it.
        surface.setRenderer(renderer)
        surface.renderMode = GLSurfaceView.RENDERMODE_WHEN_DIRTY
        addView(surface, LayoutParams(-1, -1))
        imageAvatar.visibility = GONE
        addView(imageAvatar, LayoutParams(-1, -1))
        notice.setTextColor(android.graphics.Color.WHITE)
        notice.setBackgroundColor(0xcb25212a.toInt())
        notice.visibility = GONE
        addView(notice, LayoutParams(-1, -2))
    }

    private val frame = object : Runnable {
        override fun run() {
            if (!isAttachedToWindow || disposed) return
            if (surface.visibility == VISIBLE) surface.requestRender()
            postDelayed(this, 33L)
        }
    }
    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        post(frame)
    }
    override fun onDetachedFromWindow() {
        removeCallbacks(frame)
        super.onDetachedFromWindow()
    }
    fun load(skinId: String) {
        if (skin == skinId || disposed) return
        skin = skinId
        showError(null)
        try {
            val files = AvatarFiles(context, skinId)
            val manifest = files.json("skin.json")
            val type = manifest.getJSONObject("avatar").getString("type")
            if (type == "live2d") {
                imageAvatar.release()
                imageAvatar.visibility = GONE
                surface.visibility = VISIBLE
                surface.queueEvent { renderer.select(skinId) }
                surface.requestRender()
            } else {
                require(type == "static" || type == "sprite") { context.getString(R.string.avatar_unsupported_type_fmt, type) }
                surface.queueEvent { renderer.release() }
                surface.visibility = GONE
                imageAvatar.visibility = VISIBLE
                imageAvatar.load(files, manifest)
            }
        } catch (err: Exception) {
            showError(context.getString(R.string.avatar_load_failed_fmt, err.localizedMessage.orEmpty()))
        }
    }
    private fun showError(error: String?) {
        notice.text = error
        notice.visibility = if (error == null) GONE else VISIBLE
    }
    fun motion(name: String) {
        if (disposed) return
        if (imageAvatar.visibility == VISIBLE) {
            runCatching { imageAvatar.play(name) }.onFailure { showError(it.localizedMessage) }
        } else surface.queueEvent { renderer.motion(name) }
    }
    fun expression(name: String?) { if (!disposed) surface.queueEvent { renderer.expression(name) } }
    fun lookAt(x: Float, y: Float) {
        if (disposed) return
        val reset = x == -1f && y == -1f
        val dx = if (reset) 0f else (2f * x / width.coerceAtLeast(1) - 1f).coerceIn(-1f, 1f)
        val dy = if (reset) 0f else (1f - 2f * y / height.coerceAtLeast(1)).coerceIn(-1f, 1f)
        surface.queueEvent { renderer.lookAt(dx, dy) }
    }
    fun release() {
        if (disposed) return
        disposed = true
        removeCallbacks(frame)
        imageAvatar.release()
        surface.queueEvent { renderer.release() }
    }
    fun capture(done: (Bitmap?) -> Unit) {
        if (disposed || width < 1 || height < 1) { done(null); return }
        if (imageAvatar.visibility == VISIBLE) {
            val image = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            imageAvatar.draw(Canvas(image))
            done(image)
            return
        }
        if (!surface.holder.surface.isValid) { done(null); return }
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
            PixelCopy.request(surface, bitmap, { result ->
                if (result == PixelCopy.SUCCESS) done(bitmap) else { bitmap.recycle(); done(null) }
            }, Handler(Looper.getMainLooper()))
        } catch (_: IllegalArgumentException) { bitmap.recycle(); done(null) }
    }
}

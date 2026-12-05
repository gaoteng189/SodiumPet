package lab.elcross.sodiumpet

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.SystemClock
import android.view.View
import org.json.JSONObject
import kotlin.math.sin

/** Identical geometry for the visible pet and photo capture. Manifest frame strips run left to right. */
internal class NativeImageAvatar(context: Context) : View(context) {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val source = Rect()
    private val dest = RectF()
    private var files: AvatarFiles? = null
    private var states: JSONObject? = null
    private var bitmap: Bitmap? = null
    private var frames = 1
    private var fps = 0.0
    private var loop = true
    private var start = 0L
    private var scale = 1f
    private var offsetY = 0f

    fun load(files: AvatarFiles, skin: JSONObject) {
        release()
        this.files = files
        val avatar = skin.getJSONObject("avatar")
        scale = avatar.optDouble("scale", 1.0).toFloat()
        offsetY = avatar.optDouble("offsetY", 0.0).toFloat()
        states = if (avatar.optString("type") == "sprite") skin.getJSONObject("states") else null
        if (states != null) play("idle") else setImage(avatar.getString("entry"), 1, 0.0, true)
    }

    fun play(name: String) {
        val state = states?.optJSONObject(name) ?: return
        setImage(state.getString("image"), state.optInt("frames", 1), state.optDouble("fps", 8.0), state.optBoolean("loop", true))
    }

    private fun setImage(path: String, count: Int, rate: Double, repeat: Boolean) {
        val data = requireNotNull(files).bytes(path)
        bitmap = requireNotNull(BitmapFactory.decodeByteArray(data, 0, data.size)) { context.getString(R.string.avatar_texture_failed_fmt, path) }
        frames = count.coerceIn(1, bitmap!!.width)
        fps = rate.coerceIn(0.0, 120.0)
        loop = repeat
        start = SystemClock.uptimeMillis()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val image = bitmap ?: return
        val seconds = (SystemClock.uptimeMillis() - start) / 1000.0
        val tick = (seconds * fps).toLong()
        val frame = (if (loop) tick % frames else minOf(tick, frames - 1L)).toInt()
        val frameWidth = image.width / frames
        source.set(frame * frameWidth, 0, (frame + 1) * frameWidth, image.height)
        val displayHeight = height * scale
        val displayWidth = displayHeight * frameWidth / image.height
        val breathe = if (states == null) sin(seconds * 1.6).toFloat() else 0f
        val bottom = height * (1f + offsetY) + 1.5f * breathe
        dest.set((width - displayWidth) / 2, bottom - displayHeight * (1f + 0.012f * breathe), (width + displayWidth) / 2, bottom)
        canvas.drawBitmap(image, source, dest, paint)
        if (states == null || (frames > 1 && (loop || tick < frames))) postInvalidateDelayed(33)
    }

    fun release() {
        bitmap = null
        states = null
        files = null
        invalidate()
    }
}

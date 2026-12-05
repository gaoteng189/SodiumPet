package lab.elcross.sodiumpet

import android.content.Context
import android.graphics.BitmapFactory
import android.opengl.GLES20 as GL
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import android.os.SystemClock
import android.util.Log
import com.live2d.sdk.cubism.framework.CubismFramework
import com.live2d.sdk.cubism.framework.math.CubismMatrix44
import com.live2d.sdk.cubism.framework.model.CubismUserModel
import com.live2d.sdk.cubism.framework.motion.CubismExpressionMotion
import com.live2d.sdk.cubism.framework.motion.CubismMotion
import com.live2d.sdk.cubism.framework.rendering.android.CubismRendererAndroid
import org.json.JSONObject
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.min

internal class NativeAvatarRenderer(private val context: Context, private val status: (String?) -> Unit) : GLSurfaceView.Renderer {
    private var desiredSkin = ""
    private var attemptedSkin: String? = null
    private var actor: CubismAvatar? = null
    private var width = 0
    private var height = 0
    private var previous = 0L
    private var gazeX = 0f
    private var gazeY = 0f
    private var mood: String? = null

    fun select(id: String) { desiredSkin = id }
    fun motion(name: String) { actor?.play(name) }
    fun expression(name: String?) { mood = name; actor?.emote(name) }
    fun lookAt(x: Float, y: Float) { gazeX = x; gazeY = y }
    fun release() { actor?.dispose(); actor = null; desiredSkin = "" }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        synchronized(CubismFramework::class.java) {
            if (!CubismFramework.isStarted()) {
                val options = CubismFramework.Option().apply {
                    loadFileFunction = com.live2d.sdk.cubism.framework.ICubismLoadFileFunction { path ->
                        context.assets.open(path.trimStart('/')).use { it.readBytes() }
                    }
                }
                CubismFramework.startUp(options)
                CubismFramework.initialize()
            }
        }
        // Each new EGL context needs its own shader programs and texture handles.
        CubismRendererAndroid.reloadShader()
        GL.glEnable(GL.GL_BLEND)
        GL.glBlendFunc(GL.GL_ONE, GL.GL_ONE_MINUS_SRC_ALPHA)
        attemptedSkin = null
        actor = null
        GL.glClearColor(0f, 0f, 0f, 0f)
    }
    override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) {
        width = w
        height = h
        GL.glViewport(0, 0, w, h)
        actor?.setRenderTargetSize(w, h)
    }
    override fun onDrawFrame(gl: GL10?) {
        // Cubism clears its mask framebuffer to opaque white and leaves that clear color set.
        GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, 0)
        GL.glViewport(0, 0, width, height)
        GL.glColorMask(true, true, true, true)
        GL.glClearColor(0f, 0f, 0f, 0f)
        GL.glClear(GL.GL_COLOR_BUFFER_BIT or GL.GL_DEPTH_BUFFER_BIT)
        if (width <= 0 || height <= 0 || desiredSkin.isEmpty()) return
        if (attemptedSkin != desiredSkin) {
            actor?.dispose()
            actor = null
            attemptedSkin = desiredSkin
            try {
                val next = CubismAvatar(context)
                try {
                    next.open(AvatarFiles(context, desiredSkin), width, height)
                    next.emote(mood)
                    actor = next
                } catch (e: Exception) {
                    next.dispose()
                    throw e
                }
                status(null)
            } catch (e: Exception) {
                Log.e("NativeAvatar", "Cannot load skin $desiredSkin", e)
                status(context.getString(R.string.avatar_load_failed_fmt, e.localizedMessage.orEmpty()))
            }
        }
        val now = SystemClock.uptimeMillis()
        actor?.frame(((now - previous) / 1000f).coerceIn(0f, 0.1f), width, height, gazeX, gazeY)
        previous = now
    }
}

private class CubismAvatar(private val context: Context) : CubismUserModel() {
    private val clips = mutableMapOf<String, List<CubismMotion>>()
    private val expressions = mutableMapOf<String, CubismExpressionMotion>()
    private var motionNames = JSONObject()
    private var expressionNames = JSONObject()
    private var textures = IntArray(0)
    private var minX = Float.POSITIVE_INFINITY
    private var minY = Float.POSITIVE_INFINITY
    private var maxX = Float.NEGATIVE_INFINITY
    private var maxY = Float.NEGATIVE_INFINITY
    private val matrix = CubismMatrix44.create()
    private val transform = FloatArray(16)
    private val params = CubismFramework.getIdManager()
    private val eyeX = params.getId("ParamEyeBallX")
    private val eyeY = params.getId("ParamEyeBallY")
    private val angleX = params.getId("ParamAngleX")
    private val angleY = params.getId("ParamAngleY")

    fun open(files: AvatarFiles, width: Int, height: Int) {
        val skin = files.json("skin.json")
        val entry = skin.getJSONObject("avatar").getString("entry")
        val base = entry.substringBeforeLast('/', "").let { if (it.isEmpty()) "" else "$it/" }
        val refs = files.json(entry).getJSONObject("FileReferences")
        fun read(path: String) = files.bytes(base + path)
        loadModel(read(refs.getString("Moc")), true)
        requireNotNull(model) { context.getString(R.string.avatar_cubism_unreadable) }
        val renderer = CubismRendererAndroid.create(width, height) as CubismRendererAndroid
        setupRenderer(renderer)
        renderer.isPremultipliedAlpha(true)
        val atlas = refs.getJSONArray("Textures")
        textures = IntArray(atlas.length())
        GL.glGenTextures(textures.size, textures, 0)
        for (i in textures.indices) {
            val data = read(atlas.getString(i))
            val bitmap = requireNotNull(BitmapFactory.decodeByteArray(data, 0, data.size)) { atlas.getString(i) }
            try {
                GL.glBindTexture(GL.GL_TEXTURE_2D, textures[i])
                GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_MIN_FILTER, GL.GL_LINEAR_MIPMAP_LINEAR)
                GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_MAG_FILTER, GL.GL_LINEAR)
                GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_WRAP_S, GL.GL_CLAMP_TO_EDGE)
                GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_WRAP_T, GL.GL_CLAMP_TO_EDGE)
                GLUtils.texImage2D(GL.GL_TEXTURE_2D, 0, bitmap, 0)
                // Cubism samples drawables with GL_LINEAR_MIPMAP_LINEAR.
                GL.glGenerateMipmap(GL.GL_TEXTURE_2D)
            } finally { bitmap.recycle() }
            renderer.bindTexture(i, textures[i])
        }
        motionNames = skin.optJSONObject("motions") ?: JSONObject()
        expressionNames = skin.optJSONObject("expressions") ?: JSONObject()
        refs.optJSONObject("Motions")?.let { groups ->
            for (key in groups.keys()) {
                val group = groups.getJSONArray(key)
                clips[key] = (0 until group.length()).mapNotNull { i ->
                    loadMotion(read(group.getJSONObject(i).getString("File")))
                }
            }
        }
        refs.optJSONArray("Expressions")?.let { list ->
            for (i in 0 until list.length()) {
                val item = list.getJSONObject(i)
                expressions[item.getString("Name")] = loadExpression(read(item.getString("File")))
            }
        }
        refs.optString("Physics").takeIf { it.isNotBlank() }?.let { loadPhysics(read(it)) }
        refs.optString("Pose").takeIf { it.isNotBlank() }?.let { loadPose(read(it)) }
        model.update()
        for (i in 0 until model.drawableCount) {
            if (model.getDrawableOpacity(i) <= 0f) continue
            val v = model.getDrawableVertexPositions(i)
            for (p in v.indices step 2) {
                minX = minOf(minX, v[p]); maxX = maxOf(maxX, v[p])
                minY = minOf(minY, v[p+1]); maxY = maxOf(maxY, v[p+1])
            }
        }
        require(maxX > minX && maxY > minY) { context.getString(R.string.avatar_no_visible_layers) }
        model.saveParameters()
        play("idle")
    }
    fun play(name: String) {
        val group = motionNames.optString(name, name)
        val clip = clips[group]?.firstOrNull() ?: clips.entries.firstOrNull { it.key.equals(group, true) }?.value?.firstOrNull()
        if (clip != null) motionManager.startMotionPriority(clip, 3)
    }
    fun emote(name: String?) {
        val expression = name?.let { expressions[expressionNames.optString(it, it)] }
        if (expression == null) expressionManager.stopAllMotions() else expressionManager.startMotionPriority(expression, 3)
    }
    fun frame(delta: Float, w: Int, h: Int, dx: Float, dy: Float) {
        model.loadParameters()
        if (motionManager.isFinished) play("idle")
        motionManager.updateMotion(model, delta)
        model.saveParameters()
        expressionManager.updateMotion(model, delta)
        model.addParameterValue(eyeX, dx)
        model.addParameterValue(eyeY, dy)
        model.addParameterValue(angleX, 23f * dx)
        model.addParameterValue(angleY, 18f * dy)
        physics?.evaluate(model, delta)
        pose?.updateParameters(model, delta)
        model.update()
        val scale = min(w * 0.96f / (maxX - minX), h * 0.96f / (maxY - minY))
        transform[0] = 2f * scale / w
        transform[5] = 2f * scale / h
        transform[10] = 1f
        transform[12] = -(minX + maxX) * scale / w
        transform[13] = -0.98f - minY * transform[5]
        transform[15] = 1f
        matrix.setMatrix(transform)
        val renderer = getRenderer<CubismRendererAndroid>()
        renderer.setMvpMatrix(matrix)
        renderer.drawModel()
    }
    fun dispose() {
        if (textures.isNotEmpty()) GL.glDeleteTextures(textures.size, textures, 0)
        deleteRenderer()
        delete()
    }
}

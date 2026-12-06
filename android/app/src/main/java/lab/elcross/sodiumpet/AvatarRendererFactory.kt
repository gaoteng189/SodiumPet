package lab.elcross.sodiumpet

import android.content.Context
import dalvik.system.DexClassLoader
import java.io.File
import java.security.MessageDigest

/** R1 and R5 use the same Java package names but different native model layouts. */
internal fun createAvatarRenderer(context: Context, status: (String?) -> Unit): PetAvatarRenderer {
    val labels = intArrayOf(R.string.avatar_load_failed_fmt, R.string.avatar_cubism_unreadable, R.string.avatar_no_visible_layers)
    if (File(context.applicationInfo.nativeLibraryDir).name != "arm") return NativeAvatarRenderer(context, status, labels)
    // 32 位包缺少 R1 资源时（例如没有 R1 SDK 的调试包）退回 R5 渲染器，由它报告加载失败而不是崩溃。
    return runCatching {
        Armv7Renderer.load(context).getConstructor(Context::class.java, Function1::class.java, IntArray::class.java)
            .newInstance(context, status, labels) as PetAvatarRenderer
    }.getOrElse { NativeAvatarRenderer(context, status, labels) }
}

private object Armv7Renderer {
    private var renderer: Class<*>? = null

    @Synchronized
    fun load(context: Context): Class<*> {
        renderer?.let { return it }
        val bytes = context.assets.open("cubism-armv7.dex").use { it.readBytes() }
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        val dex = File(context.codeCacheDir, "cubism-$digest.dex")
        if (!dex.isFile) {
            val temp = File.createTempFile("cubism-", ".dex", context.codeCacheDir)
            try {
                temp.outputStream().use {
                    check(temp.setReadOnly())
                    it.write(bytes)
                }
                check(temp.renameTo(dex) || dex.isFile)
            } finally {
                temp.delete()
            }
        }
        val packagePrefix = "lab.elcross.sodiumpet."
        val parent = object : ClassLoader(context.classLoader) {
            override fun loadClass(name: String, resolve: Boolean): Class<*> {
                if (name.startsWith("com.live2d.") || name.startsWith(packagePrefix + "NativeAvatarRenderer") ||
                    name.startsWith(packagePrefix + "Cubism")) throw ClassNotFoundException(name)
                return super.loadClass(name, resolve)
            }
        }
        val loader = DexClassLoader(dex.path, context.codeCacheDir.path, context.applicationInfo.nativeLibraryDir, parent)
        return loader.loadClass(packagePrefix + "NativeAvatarRenderer").also { renderer = it }
    }
}

package lab.elcross.sodiumpet

import android.content.Context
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

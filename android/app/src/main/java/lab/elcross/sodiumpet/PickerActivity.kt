package lab.elcross.sodiumpet

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.zip.ZipInputStream

/**
 * 通过系统文件选择器将资料导入当前档案。
 */
class PickerActivity : AppCompatActivity() {

    private var kind = "files"
    private var reported = false
    private val failures = mutableListOf<String>()
    private val importableExtensions = setOf("mp3", "m4a", "aac", "wav", "ogg", "flac", "opus", "wma")

    private val launcher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (kind == "folder") {
            val tree = result.data?.data
            val out = JSONArray()
            if (result.resultCode == Activity.RESULT_OK && tree != null) {
                val count = runCatching { importTree(tree) }.getOrElse {
                    failures.add(it.message ?: getString(R.string.picker_import_failed))
                    0
                }
                for (i in 0 until count) out.put(JSONObject().put("name", ""))
                if (count > 0) android.widget.Toast.makeText(this, getString(R.string.picker_music_imported, count), android.widget.Toast.LENGTH_SHORT).show()
            }
            finishPick(out)
            return@registerForActivityResult
        }
        if (result.resultCode != Activity.RESULT_OK) {
            finishPick(JSONArray())
            return@registerForActivityResult
        }
        val data = result.data
        val uris = mutableListOf<Uri>()
        if (kind == "skin") {
            data?.data?.let { uris.add(it) }
        } else {
            data?.clipData?.let { clip ->
                for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri)
            }
            if (uris.isEmpty()) data?.data?.let { uris.add(it) }
        }
        val out = JSONArray()
        for (uri in uris) {
            val info = copyIn(uri)
            if (info != null) out.put(info)
        }
        finishPick(out)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val requested = intent.getStringExtra(EXTRA_KIND) ?: "files"
        kind = if (requested == "audio") "files" else requested
        if (savedInstanceState != null) return
        if (requested == "folder") {
            // 整目录导入音乐：拷进 音乐库/<目录名>/ 下面，保留子目录结构
            kind = "folder"
            launcher.launch(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            })
            return
        }
        val mime = intent.getStringExtra(EXTRA_MIME) ?: when (requested) {
            "audio" -> "audio/*"
            "photos" -> "image/*"
            "skin" -> "application/zip"
            else -> "*/*"
        }
        val intentPick = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mime
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, kind != "skin")
        }
        if (kind == "skin") {
            intentPick.putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/zip", "application/octet-stream", "*/*"))
            intentPick.type = "*/*"
        }
        if (kind == "mod") {
            intentPick.putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))
            intentPick.type = "*/*"
        }
        if (kind == "lrc") intentPick.type = "*/*"
        launcher.launch(intentPick)
    }

    private fun displayName(uri: Uri): String {
        var name = "file"
        runCatching {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) name = c.getString(idx) ?: name
                }
            }
        }
        return name
    }

    private fun copyIn(uri: Uri): JSONObject? {
        val original = displayName(uri).replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_")
        val ext = original.substringAfterLast('.', "").lowercase()
        val home = NativeGame.home
        return try {
            when (kind) {
                "photos" -> {
                    val dir = File(home, "photos").apply { mkdirs() }
                    val name = "import-${System.currentTimeMillis()}-${(1000..9999).random()}." + (ext.ifEmpty { "png" })
                    contentResolver.openInputStream(uri).use { input ->
                        File(dir, name).outputStream().use { output -> input!!.copyTo(output) }
                    }
                    JSONObject().put("name", name).put("original", original)
                }
                "skin" -> {
                    val parent = File(home, "skins").apply { mkdirs() }
                    val base = safeId(original.substringBeforeLast('.'))
                    val id = if (base == "xiaona" || File(parent, base).exists()) "$base-${System.currentTimeMillis()}" else base
                    val dir = java.nio.file.Files.createTempDirectory(parent.toPath(), ".import-").toFile()
                    try {
                        contentResolver.openInputStream(uri).use { input -> unzip(requireNotNull(input), dir) }
                        ensureSkinJson(id, dir)
                        require(File(dir, "skin.json").isFile) { getString(R.string.picker_skin_missing_model) }
                        check(dir.renameTo(File(parent,id)))
                    } finally {
                        dir.deleteRecursively()
                    }
                    JSONObject().put("name", id)
                }
                "mod" -> {
                    require(ext == "json") { getString(R.string.picker_mod_only_json) }
                    val text = contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                        ?: throw IllegalStateException(getString(R.string.picker_read_failed))
                    val mod = JSONObject(text)
                    NativeGame.validateMod(mod)?.let { throw IllegalArgumentException(it) }
                    val dir = File(home, "mods").apply { mkdirs() }
                    var name = original
                    if (File(dir, name).exists()) name = "${System.currentTimeMillis()}-$original"
                    File(dir, name).writeText(mod.toString(2))
                    JSONObject().put("name", name)
                }
                "lrc" -> {
                    require(ext == "lrc") { getString(R.string.picker_lrc_only) }
                    val dir = File(home, "files").apply { mkdirs() }
                    contentResolver.openInputStream(uri).use { input ->
                        File(dir, original).outputStream().use { output -> input!!.copyTo(output) }
                    }
                    JSONObject().put("name", original)
                }
                else -> {
                    val dir = File(home, "files").apply { mkdirs() }
                    var name = original
                    if (File(dir, name).exists()) name = "${System.currentTimeMillis()}-$original"
                    contentResolver.openInputStream(uri).use { input ->
                        File(dir, name).outputStream().use { output -> input!!.copyTo(output) }
                    }
                    JSONObject().put("name", name).put("original", original)
                }
            }
        } catch (err: Exception) {
            failures.add(displayName(uri) + "：" + (err.message ?: getString(R.string.picker_import_failed)))
            null
        }
    }

    /** 递归把一个目录树里的音频与歌词拷进 音乐库/<目录名>/，返回拷贝的文件数 */
    private fun importTree(tree: Uri): Int {
        val library = File(NativeGame.home, "files").apply { mkdirs() }
        val rootId = DocumentsContract.getTreeDocumentId(tree)
        val rootUri = DocumentsContract.buildDocumentUriUsingTree(tree, rootId)
        val folder = File(library, sanitizeName(displayName(rootUri).ifBlank { getString(R.string.music_folder_default) }))
        folder.mkdirs()
        var copied = 0
        fun walk(parentId: String, target: File) {
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId)
            contentResolver.query(
                childrenUri,
                arrayOf(
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE
                ),
                null, null, null
            )?.use { cursor ->
                while (cursor.moveToNext() && copied < 1000) {
                    val id = cursor.getString(0)
                    val name = cursor.getString(1).orEmpty()
                    val mime = cursor.getString(2).orEmpty()
                    if (name.startsWith(".")) continue
                    if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                        val sub = File(target, sanitizeName(name))
                        sub.mkdirs()
                        walk(id, sub)
                        continue
                    }
                    val ext = name.substringAfterLast('.', "").lowercase()
                    if (ext !in importableExtensions && ext != "lrc") continue
                    val uri = DocumentsContract.buildDocumentUriUsingTree(tree, id)
                    runCatching {
                        contentResolver.openInputStream(uri).use { input ->
                            val out = uniqueChild(target, sanitizeName(name))
                            out.outputStream().use { input!!.copyTo(it) }
                        }
                        copied++
                    }.onFailure { failures.add("$name：" + (it.message ?: getString(R.string.picker_import_failed))) }
                }
            }
        }
        walk(rootId, folder)
        return copied
    }

    private fun sanitizeName(name: String): String {
        val cleaned = name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().trim('.')
        return cleaned.ifEmpty { "music" }
    }

    /** 同名时加序号，避免覆盖已经导入的文件 */
    private fun uniqueChild(dir: File, name: String): File {
        var target = File(dir, name)
        if (!target.exists()) return target
        val base = name.substringBeforeLast('.', name)
        val ext = name.substringAfterLast('.', "")
        var index = 2
        while (target.exists()) {
            val candidate = if (ext.isEmpty()) "$base ($index)" else "$base ($index).$ext"
            target = File(dir, candidate)
            index++
        }
        return target
    }

    private fun ensureSkinJson(id: String, dir: File) {
        if (File(dir, "skin.json").exists()) return
        val model = dir.walkTopDown().firstOrNull { it.isFile && it.name.endsWith(".model3.json") } ?: return
        val entry = model.relativeTo(dir).path.replace('\\', '/')
        val skin = JSONObject().apply {
            put("id", id)
            put("name", id)
            put("version", "1.0.0")
            put("flavor", "normal")
            put("avatar", JSONObject().apply {
                put("type", "live2d")
                put("entry", entry)
                put("scale", 0.4)
            })
            put("motions", JSONObject())
            put("expressions", JSONObject())
        }
        File(dir, "skin.json").writeText(skin.toString(2), Charsets.UTF_8)
    }

    private fun unzip(input: java.io.InputStream, dir: File) {
        val root = dir.canonicalPath
        ZipInputStream(input.buffered()).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                val target = File(dir, entry.name)
                require(target.canonicalPath.startsWith(root + File.separator))
                if (entry.isDirectory) {
                    target.mkdirs()
                } else {
                    target.parentFile?.mkdirs()
                    target.outputStream().use { zip.copyTo(it) }
                }
                zip.closeEntry()
            }
        }
    }

    private fun safeId(name: String): String {
        val cleaned = name.lowercase().replace(Regex("[^a-z0-9\\u4e00-\\u9fa5_-]+"), "-").trim('-')
        return cleaned.ifEmpty { "skin-" + System.currentTimeMillis() }
    }

    private fun finishPick(arr: JSONArray) {
        if (reported) return
        reported = true
        if (kind in listOf("photos", "files") && arr.length() > 0) {
            val key = NativeGame.profileKey(kind)
            val old = NativeGame.read(key) as? JSONArray ?: JSONArray()
            val list = JSONArray()
            for (entry in arr.rows()) {
                val name = entry.getString("name")
                entry.put("at", System.currentTimeMillis())
                if (kind == "photos") entry.put("file", name).put("id", name).put("favorite", false).put("category", "默认")
                list.put(entry)
            }
            for (entry in old.rows()) list.put(entry)
            NativeGame.write(key, list)
        }
        if (kind == "mod" && arr.length() > 0) NativeGame.reloadCatalog()
        val message = when {
            failures.isNotEmpty() -> failures.joinToString("\n")
            kind == "mod" && arr.length() > 0 -> getString(R.string.picker_mod_imported, arr.length())
            else -> null
        }
        if (message != null) android.widget.Toast.makeText(this, message, android.widget.Toast.LENGTH_LONG).show()
        setResult(if (arr.length() > 0) Activity.RESULT_OK else Activity.RESULT_CANCELED)
        finish()
        overridePendingTransition(0, 0)
    }

    companion object {
        private const val EXTRA_KIND = "kind"
        private const val EXTRA_MIME = "mime"

        fun start(context: Context, kind: String, mime: String) {
            val intent = Intent(context, PickerActivity::class.java).apply {
                putExtra(EXTRA_KIND, kind)
                putExtra(EXTRA_MIME, mime)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }
}

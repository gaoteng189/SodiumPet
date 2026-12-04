package lab.elcross.sodiumpet

import android.content.Context
import org.iq80.leveldb.Options
import org.iq80.leveldb.impl.Iq80DBFactory
import java.io.File
import java.nio.file.Files

/** Read a private snapshot so opening LevelDB can never compact or modify the original save. */
object LegacyStorage {
    fun read(context: Context): Map<String, String> {
        val source = File(context.applicationInfo.dataDir, "app_webview/Default/Local Storage/leveldb")
        if (!File(source, "CURRENT").isFile) return emptyMap()
        val snapshot = Files.createTempDirectory(context.cacheDir.toPath(), "save-import-").toFile()
        val prefix = "_https://appassets.androidplatform.net\u0000".toByteArray()
        try {
            source.copyRecursively(snapshot, overwrite = true)
            // Chromium uses .ldb for sorted tables. The Java reader opens them as .sst.
            snapshot.listFiles().orEmpty().filter { it.extension == "ldb" }.forEach { table ->
                val expected = File(snapshot, table.nameWithoutExtension + ".sst")
                if (!expected.exists()) table.copyTo(expected)
            }
            System.setProperty("leveldb.mmap", "false")
            System.setProperty("leveldb.snappy", "iq80")
            val result = mutableMapOf<String, String>()
            Iq80DBFactory.factory.open(snapshot, Options().createIfMissing(false)).use { db ->
                db.iterator().use { iterator ->
                    iterator.seek(prefix)
                    while (iterator.hasNext()) {
                        val entry = iterator.next()
                        if (entry.key.size <= prefix.size || prefix.indices.any { entry.key[it] != prefix[it] }) break
                        val key = decode(entry.key, prefix.size)
                        if (key.startsWith("sodiumpet.android.v1.")) result[key] = decode(entry.value, 0)
                    }
                }
            }
            return result
        } finally {
            snapshot.deleteRecursively()
        }
    }

    private fun decode(bytes: ByteArray, offset: Int): String {
        if (offset >= bytes.size) return ""
        val charset = when (bytes[offset].toInt()) {
            0 -> Charsets.UTF_16LE
            1 -> Charsets.ISO_8859_1
            else -> error("旧存档的字符串编码无法识别")
        }
        return String(bytes, offset + 1, bytes.size - offset - 1, charset)
    }
}

package lab.elcross.sodiumpet

import java.io.File

/** 本地知识库：kb 目录下的文本文件，聊天时按关键词检索注入上下文 */
object PetKnowledge {
    private val textExtensions = setOf(
        "md", "txt", "json", "csv", "log", "html", "htm",
        "yml", "yaml", "js", "ts", "py", "java", "cpp", "c", "h"
    )

    fun dir(): File = File(NativeGame.home, "kb")

    fun files(): List<File> = dir().listFiles().orEmpty()
        .filter { it.isFile && it.extension.lowercase() in textExtensions }
        .sortedBy { it.name }

    /** 去掉 1796381145715-01_ 这类时间戳/序号前缀与扩展名，念起来自然些 */
    fun cleanName(name: String): String = name
        .replace(Regex("^\\d{8,}[-_]?"), "")
        .replace(Regex("^\\d{1,3}[-_]"), "")
        .replace(Regex("\\.(md|txt|json|csv|log|html?|ya?ml|js|ts|py|java|cpp|c|h)$", RegexOption.IGNORE_CASE), "")

    /** 全部资料的名字，用于「知识库里有哪些资料」这类问题 */
    fun index(): String = files().joinToString("、") { cleanName(it.name) }

    private fun terms(query: String): Set<String> {
        val raw = query.split(Regex("[\\s，。？！、,.!?；;：:]+")).map { it.trim() }.filter { it.length >= 2 }
        val out = linkedSetOf<String>()
        for (t in raw) {
            out.add(t)
            // 长词拆成二元组，中文短语也能命中
            if (t.length > 4) for (i in 0..t.length - 2) out.add(t.substring(i, i + 2))
        }
        return out
    }

    /** 关键词打分，返回最相关的几段上下文 */
    fun search(query: String, maxDocs: Int = 5): String {
        val keys = terms(query)
        if (keys.isEmpty()) return ""
        data class Hit(val file: File, val text: String, val score: Int)

        val hits = files().mapNotNull { file ->
            val text = runCatching { file.bufferedReader().use { it.readText().take(20000) } }.getOrNull()
                ?: return@mapNotNull null
            val lower = text.lowercase()
            var score = 0
            for (key in keys) {
                val idx = lower.indexOf(key.lowercase())
                if (idx >= 0) score += if (idx < 200) 3 else 1
            }
            if (score <= 0) null else Hit(file, text, score)
        }.sortedByDescending { it.score }.take(maxDocs)
        if (hits.isEmpty()) return ""

        return hits.joinToString("\n\n") { hit ->
            var snippet = hit.text.take(1100)
            for (key in keys) {
                val idx = hit.text.lowercase().indexOf(key.lowercase())
                if (idx >= 0) {
                    snippet = hit.text.substring((idx - 200).coerceAtLeast(0), minOf(hit.text.length, idx + 900))
                    break
                }
            }
            "【" + cleanName(hit.file.name) + "】\n" + snippet
        }
    }
}

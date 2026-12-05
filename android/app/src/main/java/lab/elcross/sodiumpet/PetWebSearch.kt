package lab.elcross.sodiumpet

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** 联网搜索：先用 DuckDuckGo 即时答案，查不到再抓 Bing 结果页，都失败返回空串 */
object PetWebSearch {
    private const val UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"

    fun search(query: String): String = duckDuckGo(query).ifEmpty { bing(query) }

    private fun encode(text: String): String = URLEncoder.encode(text, "UTF-8")

    private fun get(url: String): String {
        val http = URL(url).openConnection() as HttpURLConnection
        try {
            http.connectTimeout = 5_000
            http.readTimeout = 8_000
            http.instanceFollowRedirects = true
            http.setRequestProperty("User-Agent", UA)
            if (http.responseCode !in 200..299) return ""
            return http.inputStream.bufferedReader().use { it.readText() }
        } finally {
            http.disconnect()
        }
    }

    private fun duckDuckGo(query: String): String {
        val raw = runCatching {
            get("https://api.duckduckgo.com/?q=" + encode(query) + "&format=json&no_html=1&skip_disambig=1")
        }.getOrNull().orEmpty()
        if (raw.isBlank()) return ""
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return ""
        val parts = mutableListOf<String>()
        json.optString("AbstractText").takeIf { it.isNotBlank() }?.let { parts.add(it) }
        val topics: JSONArray = json.optJSONArray("RelatedTopics") ?: JSONArray()
        for (i in 0 until minOf(4, topics.length())) {
            when (val topic = topics.opt(i)) {
                is JSONObject -> topic.optString("Text").takeIf { it.isNotBlank() }?.let { parts.add(it) }
                is String -> parts.add(topic)
            }
        }
        return parts.joinToString("\n").take(1500)
    }

    private fun bing(query: String): String {
        val html = runCatching {
            get("https://cn.bing.com/search?q=" + encode(query) + "&setlang=zh-hans")
        }.getOrNull().orEmpty()
        if (html.isBlank()) return ""
        val pattern = Regex(
            "<li class=\"b_algo\"[\\s\\S]*?<h2><a[^>]*href=\"[^\"]*\"[^>]*>([\\s\\S]*?)</a></h2>[\\s\\S]*?<p[^>]*>([\\s\\S]*?)</p>"
        )
        val items = mutableListOf<String>()
        for (match in pattern.findAll(html)) {
            val title = plain(match.groupValues[1])
            val snippet = plain(match.groupValues[2])
            if (title.isNotEmpty() || snippet.isNotEmpty()) {
                items.add(if (title.isEmpty()) snippet else "$title：$snippet")
            }
            if (items.size >= 4) break
        }
        return items.joinToString("\n").take(1500)
    }

    private fun plain(html: String): String = html
        .replace(Regex("<[^>]+>"), "")
        .replace(Regex("&[a-zA-Z]+;|&#\\d+;"), " ")
        .trim()
}

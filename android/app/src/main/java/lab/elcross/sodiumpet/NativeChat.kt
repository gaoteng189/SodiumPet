package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.random.Random

class NativeChat(private val activity: UiActivity) {
    private val game = NativeGame
    private val content by lazy {
        activity.resources.openRawResource(R.raw.chat_dialogue).bufferedReader().use { JSONObject(it.readText()) }
    }
    private val worker = Executors.newSingleThreadExecutor()
    private var pending = false
    @Volatile private var closed = false
    @Volatile private var connection: HttpURLConnection? = null
    private var transcript: LinearLayout? = null
    private var currentPage: NativePage? = null
    private var streaming = ""
    private var activeRequestProfile = ""
    private var draftField: EditText? = null

    fun show(page: NativePage) {
        currentPage = page
        page.title(activity.s(R.string.chat_title))
        val log = game.read(game.profileKey("chatlog")) as? JSONArray ?: JSONArray()
        val scroll = ScrollView(activity)
        val lines = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        transcript = lines
        scroll.addView(lines)
        val height = (activity.resources.displayMetrics.heightPixels * 0.40f).toInt().coerceAtLeast(page.dp(160))
        page.body.addView(scroll,LinearLayout.LayoutParams(-1,height))
        for (record in log.rows()) bubble(record.optString("text"),record.optString("role") == "user")
        if (pending && activeRequestProfile == game.activeProfile) bubble(streaming.ifEmpty { activity.s(R.string.chat_replying) },false)
        scroll.post { scroll.fullScroll(ScrollView.FOCUS_DOWN) }
        val field = EditText(activity).apply {
            hint = activity.s(R.string.chat_placeholder_fmt, game.state.optString("name","小钠"))
            minHeight = page.dp(48)
            maxLines = 3
            setTextColor(page.colors.onSurface)
            setHintTextColor(page.colors.onVariant)
            imeOptions = EditorInfo.IME_ACTION_SEND
            setSingleLine(true)
        }
        page.body.addView(field)
        draftField = field
        fun submit() {
            val value = field.text.toString().trim()
            if (value.isEmpty()) return
            if (pending) { activity.toast(activity.s(R.string.chat_busy)); return }
            field.setText("")
            send(value)
        }
        field.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEND) { submit(); true } else false
        }
        page.button(activity.s(R.string.chat_send)) { submit() }
        page.button(activity.s(R.string.chat_choose_topic)) { if (!pending) choosePreset() else activity.toast(activity.s(R.string.hint_wait)) }
        if (log.length() != 0) page.button(activity.s(R.string.chat_clear_log)) {
            AlertDialog.Builder(activity).setMessage(activity.s(R.string.chat_clear_confirm))
                .setPositiveButton(activity.s(R.string.chat_clear)) { _,_ ->
                    if (!pending) { game.write(game.profileKey("chatlog"),JSONArray()); renderAgain() }
                    else activity.toast(activity.s(R.string.chat_clear_busy))
                }.setNegativeButton(activity.s(R.string.action_cancel),null).show()
        }
    }
    private fun bubble(text: String, mine: Boolean): TextView? {
        val page = currentPage ?: return null
        val stack = transcript ?: return null
        return TextView(activity).apply {
            this.text = text
            textSize = 15f
            setTextColor(if (mine) page.colors.onAccent else page.colors.onSurface)
            setTextIsSelectable(true)
            setPadding(page.dp(12),page.dp(9),page.dp(12),page.dp(9))
            maxWidth = (activity.resources.displayMetrics.widthPixels * 0.78f).toInt()
            background = GradientDrawable().apply {
                cornerRadius = page.dp(14).toFloat()
                setColor(if (mine) page.colors.accent else page.colors.surface2)
            }
            stack.addView(this,LinearLayout.LayoutParams(-2,-2).apply {
                gravity = if (mine) Gravity.END else Gravity.START
                bottomMargin = page.dp(7)
            })
        }
    }
    private fun renderAgain() {
        val page = currentPage ?: return
        if (transcript?.isAttachedToWindow != true) return
        val draft = draftField?.text?.toString().orEmpty()
        page.body.removeAllViews()
        show(page)
        draftField?.setText(draft)
    }
    private fun append(key: String, role: String, text: String) {
        val log = game.read(key) as? JSONArray ?: JSONArray()
        while (log.length() >= 80) log.remove(0)
        log.put(JSONObject().put("role",role).put("text",text).put("at",System.currentTimeMillis()))
        game.write(key,log)
    }
    private fun choosePreset() {
        val flavor = if (game.normal) "normal" else "chemistry"
        val pool = content.getJSONObject("presets").getJSONArray(flavor).rows()
        val now = System.currentTimeMillis()
        var cycle = game.state.optJSONObject("presets")
        if (cycle == null || cycle.optString("flavor") != flavor || cycle.optLong("cycleAt") <= now || !cycle.has("ids")) {
            cycle = JSONObject().put("flavor",flavor).put("cycleAt",now + 1_800_000)
                .put("ids",JSONArray(pool.shuffled().take(Random.nextInt(5,8)).map { it.getString("id") })).put("used",JSONArray())
            game.state.put("presets",cycle)
            game.flush()
        }
        val ids = cycle.getJSONArray("ids")
        val used = cycle.optJSONArray("used") ?: JSONArray().also { cycle.put("used",it) }
        val options = (0 until ids.length()).mapNotNull { i ->
            pool.find { it.getString("id") == ids.optString(i) && (0 until used.length()).none { j -> used.optString(j) == ids.optString(i) } }
        }
        if (options.isEmpty()) { activity.toast(activity.s(R.string.chat_topics_done)); return }
        val labels = options.map { it.getString(if (game.normal) "textNormal" else "text") }
        PetChoiceMenu.show(activity, activity.s(R.string.chat_choose_topic), labels) { i ->
            val entry = options[i]
            val score = listOf("mood","electron","satiety","paraffin").map { game.stats.optDouble(it) }.average()
            val probability = if (entry.optString("kind") == "random") 0.5 else (0.35 + (score - 50) / 125).coerceIn(0.15,0.85)
            val good = Random.nextDouble() < probability
            used.put(entry.getString("id"))
            val effects = entry.getJSONObject(if (good) "good" else "bad")
            game.applyEffects(effects)
            val answer = entry.getString(if (good) "replyGood" else "replyBad")
            val key = game.profileKey("chatlog")
            append(key,"user",labels[i]); append(key,"assistant",answer)
            game.onMessage?.invoke(answer)
            activity.toast(effects.optString("toast"))
            renderAgain()
        }
    }
    private fun effect(text: String) {
        val rules = listOf(
            "摸头|摸摸|乖|抱抱" to mapOf("mood" to 4,"bond" to 1), "夸|可爱|好看|厉害|喜欢" to mapOf("mood" to 3,"bond" to 1),
            "吃饭|吃点什么|饿不饿" to mapOf("satiety" to 5), "睡|休息|困" to mapOf("electron" to 5),
            "钠离子|Na\\+|失电子" to mapOf("mood" to -3), "扔进水里|丢水里|加水|遇水" to mapOf("mood" to -4),
            "抛光|擦一擦|变暗" to mapOf("mood" to 2,"bond" to 1))
        rules.firstOrNull { Regex(it.first).containsMatchIn(text) }?.let { game.applyEffects(JSONObject(it.second)) }
    }
    /**
     * 边流式边过滤模型的思考内容：<think>…</think> / <thinking>…</thinking> 整段丢弃
     * （含还没闭合的），顺带丢掉 <|…|> 特殊 token 与 BOM。只吐出确定不会再变的正文，
     * 所以已显示的文本不会回退。
     */
    private class ThinkFilter(private val sink: (String) -> Unit) {
        private val open = "<think>"
        private val openAlt = "<thinking>"
        private val close = "</think>"
        private val closeAlt = "</thinking>"
        private val hold = StringBuilder()
        private val all = StringBuilder()
        private var inside = false
        private var discarding = false

        fun push(chunk: String) {
            for (c in chunk) {
                if (c == '\uFEFF') continue
                hold.append(c)
                when {
                    discarding -> {
                        if (hold.endsWith("|>") || hold.length > 64) {
                            hold.setLength(0)
                            discarding = false
                        }
                    }
                    inside -> {
                        if (endsWith(close) || endsWith(closeAlt)) {
                            hold.setLength(0)
                            inside = false
                        } else if (hold.length > closeAlt.length) {
                            hold.delete(0, hold.length - closeAlt.length)
                        }
                    }
                    endsWith(open) || endsWith(openAlt) -> {
                        hold.setLength(0)
                        inside = true
                    }
                    endsWith(close) || endsWith(closeAlt) -> hold.setLength(0)
                    hold.endsWith("<|") -> {
                        val prefix = hold.substring(0, hold.length - 2)
                        if (prefix.isNotEmpty()) {
                            all.append(prefix)
                            sink(prefix)
                        }
                        hold.setLength(0)
                        discarding = true
                    }
                    else -> {
                        val keep = pendingTagLength(hold)
                        if (hold.length > keep) {
                            val emit = hold.substring(0, hold.length - keep)
                            hold.delete(0, hold.length - keep)
                            if (emit.isNotEmpty()) {
                                all.append(emit)
                                sink(emit)
                            }
                        }
                    }
                }
            }
        }

        fun finish(): String {
            if (!inside && !discarding && hold.isNotEmpty() && hold.length > pendingTagLength(hold)) {
                all.append(hold)
                sink(hold.toString())
            }
            hold.setLength(0)
            inside = false
            discarding = false
            return all.toString()
        }

        /** hold 末尾有多少字符还可能是 think 标签的开头，需要先压住 */
        private fun pendingTagLength(text: StringBuilder): Int {
            for (len in minOf(text.length, closeAlt.length) downTo 1) {
                val tail = text.substring(text.length - len)
                if (open.startsWith(tail, true) || openAlt.startsWith(tail, true) ||
                    close.startsWith(tail, true) || closeAlt.startsWith(tail, true)
                ) return len
                if (tail == "<|") return len
            }
            return 0
        }

        private fun endsWith(tag: String): Boolean =
            hold.length >= tag.length &&
                hold.regionMatches(hold.length - tag.length, tag, 0, tag.length, ignoreCase = true)
    }

    private fun systemPrompt(cfg: JSONObject): String {
        val card = cfg.optJSONArray("personas")?.rows()?.find { it.optString("id") == cfg.optString("activePersona","xiaona") }
        val persona = card?.optString("prompt")?.trim().orEmpty()
        val flavor = if (game.normal) "normal" else "chemistry"
        val owner = cfg.optString("userName").ifBlank { "你" }
        val base = persona.ifBlank { content.getJSONObject("prompt").getString(flavor).replace("__OWNER__",owner) }
        return "$base\n称呼主人：$owner。角色：" + game.state.optString("name") + "。当前等级：" + game.level +
            "。经费：" + game.state.optLong("money") + "。当前状态：" + game.stats.toString()
    }
    private fun knowledge(question: String, cfg: JSONObject): String {
        var context = PetKnowledge.search(question)
        val files = PetKnowledge.files()
        if (context.isEmpty() && files.isNotEmpty()) {
            context = "已收录资料：" + files.take(8).joinToString("、") { PetKnowledge.cleanName(it.name) }
        }
        // 问「有哪些资料」时把全部名字给模型，避免只看到检索命中的几篇
        if (files.isNotEmpty() && Regex("知识库|资料库|资料|文档|文件|目录").containsMatchIn(question)) {
            context = (if (context.isEmpty()) "" else context + "\n\n") + "知识库共 ${files.size} 份资料：" + PetKnowledge.index()
        }
        val looksLikeQuestion = Regex("[？?]|吗|呢|为什么|怎么|如何|多少|是什么|谁是|哪里").containsMatchIn(question)
        if (cfg.optBoolean("webSearch", true) && looksLikeQuestion && question.length >= 6) {
            val web = runCatching { PetWebSearch.search(question) }.getOrDefault("")
            if (web.isNotEmpty()) context = (if (context.isEmpty()) "" else context + "\n\n") + "【联网搜索结果】\n" + web
        }
        return context
    }

    private fun searchCommand(text: String): String? {
        val match = Regex("^(?:搜索|帮我查|查一下|search)[:：\\s]+(.+)", RegexOption.IGNORE_CASE).find(text) ?: return null
        val query = match.groupValues[1].trim()
        if (query.isEmpty()) return null
        val results = runCatching { PetWebSearch.search(query) }.getOrDefault("")
        if (results.isEmpty()) return "（挠头）没查到诶，网络好像不太配合 (・_・;)"
        return "搜索结果：\n$results\n\n请用小钠的语气、三句话以内总结回答这个问题：「$query」"
    }

    private fun send(text: String) {
        val key = game.profileKey("chatlog")
        activeRequestProfile = game.activeProfile
        val cfg = game.read(game.profileKey("llm")) as? JSONObject ?: JSONObject()
        val prior = game.read(key) as? JSONArray ?: JSONArray()
        val messages = JSONArray()
        val system = systemPrompt(cfg)
        for (row in prior.rows().takeLast(cfg.optInt("maxHistory",8).coerceIn(0,100))) {
            messages.put(JSONObject().put("role",row.optString("role")).put("content",row.optString("text")))
        }
        messages.put(JSONObject().put("role","user").put("content",text))
        effect(text)
        append(key,"user",text)
        val fallback = content.getJSONArray("fallback")
        if (!cfg.optBoolean("enabled",true) || cfg.optString("apiKey").isBlank()) {
            val reply = fallback.getString(Random.nextInt(fallback.length()))
            append(key,"assistant",reply)
            game.onMessage?.invoke(reply)
            renderAgain()
            return
        }
        pending = true
        streaming = ""
        renderAgain()
        val request = JSONObject(cfg.toString())
        worker.execute {
            val result = runCatching {
                val command = searchCommand(text)
                if (command != null && !command.startsWith("搜索结果：")) return@runCatching command
                val userContent = command ?: text
                val context = if (command == null) knowledge(text, request) else ""
                val prompt = if (context.isEmpty()) system else system + "\n【知识库参考】\n" + context
                val history = JSONArray().put(JSONObject().put("role","system").put("content",prompt))
                messages.rows().dropLast(1).forEach { history.put(it) }
                history.put(JSONObject().put("role","user").put("content",userContent))
                requestStream(request,history)
            }
            activity.runOnUiThread {
                if (closed) return@runOnUiThread
                pending = false
                result.onSuccess { reply ->
                    append(key,"assistant",reply)
                    if (activeRequestProfile == game.activeProfile) {
                        game.onMessage?.invoke(reply)
                        saveRequestedFile(text,reply)
                    }
                }.onFailure { activity.toast(activity.s(R.string.chat_reply_failed_fmt, it.message.orEmpty())) }
                renderAgain()
            }
        }
    }
    private fun saveRequestedFile(text: String, answer: String) {
        val pattern = Regex("""(?:保存|写成|写到|创建)[^\n]{0,20}?([\w\p{IsHan}][\w\p{IsHan}.-]*\.(?:md|txt|py|js|ts|html|css|cpp|c|java|json))""")
        val name = pattern.find(text)?.groupValues?.get(1) ?: return
        runCatching { File(File(game.home,"workspace").apply { mkdirs() },name).writeText(answer) }
            .onSuccess { activity.toast(activity.s(R.string.chat_saved_workspace_fmt, name)) }
            .onFailure { activity.toast(activity.s(R.string.chat_write_failed)) }
    }
    private fun requestStream(cfg: JSONObject, history: JSONArray): String {
        val url = URL(cfg.optString("baseUrl","https://api.deepseek.com").trimEnd('/') + "/chat/completions")
        val http = url.openConnection() as HttpURLConnection
        connection = http
        try {
            http.connectTimeout = 15_000
            http.readTimeout = 45_000
            http.requestMethod = "POST"
            http.doOutput = true
            http.instanceFollowRedirects = false
            http.setRequestProperty("Content-Type","application/json")
            http.setRequestProperty("Authorization","Bearer " + cfg.getString("apiKey"))
            val body = JSONObject().put("model",cfg.optString("model","deepseek-chat")).put("messages",history)
                .put("temperature",cfg.optDouble("temperature",0.9)).put("stream",true)
            val effort = cfg.optString("reasoningEffort")
            if (effort in setOf("low","medium","high")) body.put("reasoning_effort",effort)
            http.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (http.responseCode !in 200..299) error("HTTP ${http.responseCode}")
            val filter = ThinkFilter { chunk ->
                activity.runOnUiThread {
                    if (!pending || closed || activeRequestProfile != game.activeProfile) return@runOnUiThread
                    streaming += chunk
                    val lines = transcript ?: return@runOnUiThread
                    (lines.getChildAt(lines.childCount - 1) as? TextView)?.text = streaming
                }
            }
            http.inputStream.bufferedReader().use { reader ->
                if (http.contentType.orEmpty().contains("application/json")) {
                    filter.push(JSONObject(reader.readText()).getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content"))
                } else {
                    while (!closed) {
                        val line = reader.readLine() ?: break
                        if (!line.startsWith("data:")) continue
                        val raw = line.substringAfter(':').trim()
                        if (raw == "[DONE]") break
                        val delta = JSONObject(raw).optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("delta")?.optString("content").orEmpty()
                        if (delta.isEmpty() || delta == "null") continue
                        filter.push(delta)
                    }
                }
            }
            return filter.finish().trim().ifBlank { error(activity.s(R.string.chat_no_reply)) }
        } finally { http.disconnect(); connection = null }
    }
    fun close() { closed = true; connection?.disconnect(); worker.shutdownNow() }
}

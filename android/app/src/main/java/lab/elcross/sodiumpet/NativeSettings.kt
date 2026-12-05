package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.view.Gravity
import android.widget.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToInt

class NativeSettings(private val activity: UiActivity) {
    private lateinit var page: NativePage
    private var currentSection = "graphic"
    private val game = NativeGame
    private val sections = linkedMapOf("graphic" to "图形", "interact" to "互动", "text" to "文本",
        "role" to "角色", "save" to "存档", "ai" to "AI", "kb" to "知识库")

    fun show(page: NativePage, section: String = currentSection) {
        this.page = page
        currentSection = section.takeIf { it in sections } ?: "graphic"
        page.body.removeAllViews()
        page.button("设置分类　" + sections.getValue(currentSection) + "　▾") {
            choose("设置分类", sections.values.toList(), sections.keys.indexOf(currentSection)) {
                activity.navigate("settings", sections.keys.elementAt(it))
            }
        }
        when (currentSection) {
            "graphic" -> graphics()
            "interact" -> interaction()
            "text" -> flavor()
            "role" -> roles()
            "save" -> profiles()
            "ai" -> ai()
            "kb" -> knowledge()
        }
        page.button("退出桌宠") {
            confirm("退出桌宠？", "退出") {
                PetRuntime.service?.quitApp()
                activity.finish()
            }
        }
    }

    private fun update(key: String, value: Any) = game.configure(JSONObject().put(key, value))
    private fun message(text: String) = Toast.makeText(activity, text, Toast.LENGTH_SHORT).show()

    private fun confirm(title: String, action: String, accepted: () -> Unit) {
        AlertDialog.Builder(activity).setTitle(title).setNegativeButton("取消", null)
            .setPositiveButton(action) { _, _ -> accepted() }.show()
    }

    private fun choose(title: String, choices: List<String>, selected: Int, accept: (Int) -> Unit) {
        AlertDialog.Builder(activity).setTitle(title)
            .setSingleChoiceItems(choices.toTypedArray(), selected) { dialog, index ->
                dialog.dismiss()
                accept(index)
            }.setNegativeButton("取消", null).show()
    }

    private fun edit(label: String, value: String = "", multiline: Boolean = false, accept: (String) -> Unit) {
        val field = EditText(activity).apply {
            setSingleLine(!multiline)
            if (multiline) { minLines = 3; maxLines = 8 }
            setText(value)
            setSelection(length())
            hint = label
        }
        val container = FrameLayout(activity).apply {
            setPadding(page.dp(20), page.dp(8), page.dp(20), 0)
            addView(field)
        }
        val dialog = AlertDialog.Builder(activity).setTitle(label).setView(container)
            .setNegativeButton("取消", null).setPositiveButton("保存", null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val next = field.text.toString().trim()
                if (next.isEmpty()) field.error = "请输入" + label else {
                    accept(next)
                    dialog.dismiss()
                }
            }
        }
        dialog.show()
    }

    private fun toggle(label: String, checked: Boolean, change: (Boolean) -> Unit) {
        page.body.addView(Switch(activity).apply {
            text = label
            textSize = 16f
            setTextColor(page.colors.onSurface)
            minHeight = page.dp(52)
            setPadding(0, page.dp(4), page.dp(4), page.dp(4))
            switchPadding = page.dp(12)
            isChecked = checked
            val states = arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf())
            thumbTintList = ColorStateList(states, intArrayOf(page.colors.accent, page.colors.onVariant))
            setOnCheckedChangeListener { _, enabled -> change(enabled) }
        })
    }

    private fun slider(label: String, value: Double, minimum: Double, maximum: Double, change: (Double) -> Unit) {
        val title = page.text("")
        fun display(amount: Double) { title.text = String.format(Locale.ROOT, "%s　%.2f", label, amount) }
        display(value)
        page.body.addView(SeekBar(activity).apply {
            max = ((maximum - minimum) * 20).roundToInt()
            progress = ((value - minimum) * 20).roundToInt().coerceIn(0, max)
            contentDescription = label
            minimumHeight = page.dp(48)
            progressTintList = ColorStateList.valueOf(page.colors.accent)
            thumbTintList = ColorStateList.valueOf(page.colors.accent)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                private var dragging = false
                override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                    val amount = minimum + progress / 20.0
                    display(amount)
                    if (fromUser && !dragging) change(amount)
                }
                override fun onStartTrackingTouch(bar: SeekBar) { dragging = true }
                override fun onStopTrackingTouch(bar: SeekBar) {
                    dragging = false
                    change(minimum + bar.progress / 20.0)
                }
            })
        })
    }

    private fun graphics() {
        val cfg = game.config
        slider("缩放等级", cfg.optDouble("scale", 0.75), 0.5, 1.5) { update("scale", it) }
        toggle("拖到屏幕边缘时自动吸附", cfg.optBoolean("edgeSnap", true)) { update("edgeSnap", it) }
        val names = listOf("原版默认（深色）", "日间（浅色）")
        val index = if (cfg.optString("theme") == "day") 1 else 0
        page.section("主题")
        page.button(names[index]) {
            choose("主题", names, index) {
                update("theme", if (it == 1) "day" else "night")
                activity.recreate()
            }
        }
        page.section("主色")
        val row = LinearLayout(activity)
        page.body.addView(row)
        for ((name, hex) in listOf("黄" to "#ffd54a", "蓝" to "#6fc8ff", "粉" to "#ff8fb1", "绿" to "#8ef0b0", "紫" to "#cf9bff")) {
            val selected = cfg.optString("accent").equals(hex, ignoreCase = true)
            val target = FrameLayout(activity).apply {
                contentDescription = "主色 · $name"
                isSelected = selected
                isFocusable = true
                setOnClickListener { update("accent", hex); activity.recreate() }
            }
            val dot = TextView(activity).apply {
                gravity = Gravity.CENTER
                text = if (selected) "✓" else ""
                setTextColor(Color.BLACK)
                background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor(hex)) }
            }
            target.addView(dot, FrameLayout.LayoutParams(page.dp(30), page.dp(30), Gravity.CENTER))
            row.addView(target, LinearLayout.LayoutParams(0, page.dp(48), 1f))
        }
    }

    private fun interaction() {
        val cfg = game.config
        toggle("视线跟随触点", cfg.optBoolean("eyeFollow")) { update("eyeFollow", it) }
        toggle("随机事件（遇水等）", cfg.optBoolean("eventsEnabled", true)) { update("eventsEnabled", it) }
        toggle("饿了自动买东西", cfg.optBoolean("autoBuy")) { update("autoBuy", it) }
        page.section("音乐与歌词")
        toggle("歌词浮窗", cfg.optBoolean("lyricEnabled", false)) { enabled ->
            val service = PetRuntime.service
            if (service == null) {
                update("lyricEnabled", enabled)
                message("启动桌宠后生效")
            } else update("lyricEnabled", enabled)
        }
        page.button("歌词浮窗样式") { activity.navigate("editor", "lyric") }
        page.button("本地音乐") { activity.navigate("music") }
        page.section("作息")
        for ((label, key, initial) in listOf(Triple("睡觉时间", "sleepAt", "23:30"), Triple("起床时间", "wakeAt", "07:30"))) {
            val value = cfg.optString(key, initial)
            page.button("$label　$value") {
                TimePickerDialog(activity, { _, hour, minute ->
                    update(key, String.format(Locale.ROOT, "%02d:%02d", hour, minute))
                    show(page)
                }, value.substringBefore(':').toIntOrNull()?.coerceIn(0, 23) ?: 0,
                    value.substringAfter(':').toIntOrNull()?.coerceIn(0, 59) ?: 0, true).show()
            }
        }
    }

    private fun flavor() {
        val choices = linkedMapOf("auto" to "自动（跟随角色）", "chemistry" to "化学风格", "normal" to "普通桌宠风格")
        val key = game.config.optString("flavorMode", "auto")
        page.section("文本风格")
        page.button(choices[key] ?: choices.getValue("auto")) {
            choose("文本风格", choices.values.toList(), choices.keys.indexOf(key)) {
                update("flavorMode", choices.keys.elementAt(it))
                show(page)
            }
        }
        page.text("文本风格会改变状态名称和聊天人设。")
    }

    private fun skins(): Map<String, String> {
        val skins = linkedMapOf("xiaona" to "小钠（内置）")
        for (dir in File(game.home, "skins").listFiles().orEmpty().sortedBy { it.name }) {
            val manifest = File(dir, "skin.json")
            if (!dir.isDirectory || dir.name == "xiaona" || !manifest.isFile) continue
            skins[dir.name] = runCatching { JSONObject(manifest.readText()).optString("name", dir.name) }.getOrDefault(dir.name)
        }
        return skins
    }

    private fun roles() {
        for ((id, name) in skins()) {
            val active = id == game.config.optString("currentSkin", "xiaona")
            page.section(name + if (active) " · 当前角色" else "")
            if (!active) page.button("切换为$name") { update("currentSkin", id); show(page) }
            if (id != "xiaona") page.button("重命名") {
                edit("角色名", name) { next ->
                    val manifest = File(game.home, "skins/$id/skin.json")
                    runCatching { manifest.writeText(JSONObject(manifest.readText()).put("name", next).toString(2)) }
                        .onFailure { message("角色重命名失败") }
                    show(page)
                }
            }
        }
        page.button("导入 Live2D 压缩包") { activity.pick("skin") }
    }

    private fun profiles() {
        for (record in game.profiles.rows()) {
            val id = record.getString("id")
            val name = record.optString("name", id)
            val active = id == game.activeProfile
            page.button(name + if (active) "　·　当前存档" else "") {
                val actions = if (active) listOf("重命名") else listOf("切换", "重命名", "删除")
                AlertDialog.Builder(activity).setTitle(name).setItems(actions.toTypedArray()) { _, i ->
                    when (actions[i]) {
                        "切换" -> { game.switchProfile(id); activity.recreate() }
                        "重命名" -> edit("存档名", name) { game.renameProfile(id, it); show(page) }
                        "删除" -> confirm("永久删除存档「$name」？", "删除") { game.deleteProfile(id); show(page) }
                    }
                }.show()
            }
        }
        page.button("新建存档") {
            val skins = skins()
            fun create(id: String) = edit("新存档名") { game.createProfile(it, id); show(page) }
            if (skins.size == 1) create(skins.keys.first()) else choose("新存档的角色", skins.values.toList(), -1) {
                create(skins.keys.elementAt(it))
            }
        }
        page.section("主人生日")
        val birthday = game.state.optString("birthday")
        page.button(birthday.ifEmpty { "设置生日" }) {
            DatePickerDialog(activity, { _, _, month, day ->
                message(game.action("birthday:set", String.format(Locale.ROOT, "%02d-%02d", month + 1, day)))
                show(page)
            }, 2000, (birthday.substringBefore('-').toIntOrNull() ?: 1) - 1, birthday.substringAfter('-').toIntOrNull() ?: 1).show()
        }
        page.text("生日每 30 天可修改一次。")
        page.section("扩展")
        page.button("MOD 管理") { activity.navigate("mods") }
        page.text("MOD 可以新增或覆盖物品与活动，停用后立即失效。")
    }

    private fun ai() {
        val key = game.profileKey("llm")
        val cfg = (game.read(key) as? JSONObject)?.let { JSONObject(it.toString()) } ?: JSONObject()
        val personas = cfg.optJSONArray("personas") ?: JSONArray().put(JSONObject().put("id", "xiaona")
            .put("name", "小钠（内置）").put("builtin", true).put("prompt", ""))
        val cards = personas.rows()
        val card = cards.find { it.optString("id") == cfg.optString("activePersona") } ?: cards.firstOrNull()
        fun storeCards(next: JSONArray, active: String) {
            val latest = (game.read(key) as? JSONObject) ?: JSONObject()
            game.write(key, latest.put("personas", next).put("activePersona", active))
            show(page)
        }
        page.section("人设卡")
        if (card != null) {
            page.button(card.optString("name")) {
                choose("当前人设", cards.map { it.optString("name") }, cards.indexOf(card)) {
                    storeCards(personas, cards[it].getString("id"))
                }
            }
            if (!card.optBoolean("builtin") && card.optString("id") != "xiaona") {
                page.button("编辑人设内容") {
                    edit("人设内容", card.optString("prompt"), multiline = true) {
                        card.put("prompt", it); storeCards(personas, card.getString("id"))
                    }
                }
                page.button("重命名人设") {
                    edit("人设名称", card.optString("name")) {
                        card.put("name", it); storeCards(personas, card.getString("id"))
                    }
                }
                if (cards.size > 1) page.button("删除人设") {
                    confirm("删除这张人设卡？", "删除") {
                        personas.remove(cards.indexOf(card))
                        storeCards(personas, personas.getJSONObject(0).getString("id"))
                    }
                }
            }
        }
        page.button("新建人设") {
            edit("人设名称") { name ->
                edit("人设内容", multiline = true) { prompt ->
                    val id = UUID.randomUUID().toString()
                    storeCards(personas.put(JSONObject().put("id", id).put("name", name).put("prompt", prompt)), id)
                }
            }
        }
        page.section("AI 对话")
        toggle("启用 AI 对话", cfg.optBoolean("enabled", true)) {
            cfg.put("enabled", it)
            game.write(key, cfg)
        }
        page.button("配置接口与称呼") { editAi(cfg, key) }
    }

    private fun editAi(cfg: JSONObject, key: String) {
        val body = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(page.dp(20), 0, page.dp(20), 0)
        }
        fun field(label: String, value: String, input: Int): EditText {
            body.addView(TextView(activity).apply { text = label; setPadding(0, page.dp(8), 0, 0) })
            return EditText(activity).apply {
                inputType = input
                setSingleLine()
                contentDescription = label
                setText(value)
                body.addView(this)
            }
        }
        val name = field("怎么称呼你", cfg.optString("userName"), InputType.TYPE_CLASS_TEXT)
        val url = field("接口地址", cfg.optString("baseUrl", "https://api.deepseek.com"),
            InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        val model = field("模型", cfg.optString("model", "deepseek-chat"), InputType.TYPE_CLASS_TEXT)
        val secret = field("API 密钥", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        if (cfg.optString("apiKey").isNotEmpty()) secret.hint = "已保存 · 留空沿用"
        val temperature = field("温度（0.2–1.4）", cfg.optDouble("temperature", 0.9).toString(),
            InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val dialog = AlertDialog.Builder(activity).setTitle("AI 对话设置").setView(ScrollView(activity).apply { addView(body) })
            .setNegativeButton("取消", null).setPositiveButton("保存", null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val temp = temperature.text.toString().toDoubleOrNull()
                if (temp == null || temp !in 0.2..1.4) {
                    temperature.error = "请输入 0.2 至 1.4 的数值"
                    return@setOnClickListener
                }
                cfg.put("userName", name.text.toString().trim()).put("baseUrl", url.text.toString().trim())
                    .put("model", model.text.toString().trim()).put("temperature", temp)
                if (secret.text.isNotEmpty()) cfg.put("apiKey", secret.text.toString().trim())
                game.write(key, cfg)
                dialog.dismiss()
                message("AI 设置已保存")
            }
        }
        dialog.show()
    }

    private fun knowledge() {
        val entries = File(game.home, "kb").listFiles().orEmpty().filter { it.isFile }.sortedBy { it.name }
        if (entries.isEmpty()) page.text("在资料库中导入 .md 或 .txt 文件，再选择「存知识库」。")
        for (file in entries) {
            page.button(file.name) {
                confirm("从知识库删除「${file.name}」？", "删除") {
                    if (!file.delete()) message("删除失败")
                    show(page)
                }
            }
        }
    }
}

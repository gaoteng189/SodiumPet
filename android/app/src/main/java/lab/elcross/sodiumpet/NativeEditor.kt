package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.graphics.ColorUtils
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.roundToInt

/** 编辑模式：物品 / 活动表单、歌词浮窗样式，以及高级 JSON 编辑。 */
class NativeEditor(private val activity: UiActivity) {
    private lateinit var page: NativePage
    private var section = "items"

    private val sections = linkedMapOf("items" to "物品", "jobs" to "活动", "lyric" to "歌词浮窗", "json" to "高级 JSON")

    private data class Field(
        val key: String,
        val label: String,
        val value: String,
        val numeric: Boolean = false,
        val multiline: Boolean = false,
        val choices: Map<String, String>? = null
    )

    fun show(page: NativePage, argument: String = "") {
        this.page = page
        if (argument.isNotBlank() && argument in sections) section = argument
        page.body.removeAllViews()
        page.button("编辑分类　" + sections.getValue(section) + "　▾") {
            AlertDialog.Builder(activity).setTitle("编辑分类")
                .setSingleChoiceItems(sections.values.toTypedArray(), sections.keys.indexOf(section)) { dialog, index ->
                    dialog.dismiss()
                    activity.navigate("editor", sections.keys.elementAt(index))
                }.setNegativeButton("取消", null).show()
        }
        when (section) {
            "jobs" -> jobs()
            "lyric" -> lyric()
            "json" -> json()
            else -> items()
        }
    }

    // ------------------------------------------------------------ 物品 / 活动

    private fun items() {
        page.section("物品 · ${NativeGame.items.size}")
        page.text("修改会写入 catalog.json，MOD 提供的条目以 MOD 为准。")
        page.button("新建物品") {
            val item = JSONObject()
                .put("id", "custom-" + System.currentTimeMillis())
                .put("name", "新物品")
                .put("nameNormal", "新物品")
                .put("category", "meal")
                .put("price", 10)
                .put("icon", "🧪")
                .put("desc", "")
                .put("effects", JSONObject())
            upsert("items", item)
            activity.toast("已创建，点开条目编辑")
            activity.refresh()
        }
        for (item in NativeGame.items) {
            page.button(item.optString("icon") + "  " + NativeGame.itemName(item) + "　◆ " + item.optInt("price")) {
                AlertDialog.Builder(activity).setTitle(NativeGame.itemName(item))
                    .setItems(arrayOf("编辑", "删除")) { _, index ->
                        if (index == 0) editItem(item) else {
                            AlertDialog.Builder(activity).setMessage("删除「${NativeGame.itemName(item)}」？")
                                .setNegativeButton("取消", null)
                                .setPositiveButton("删除") { _, _ ->
                                    removeEntry("items", item.optString("id"))
                                    activity.refresh()
                                }.show()
                        }
                    }.show()
            }
        }
    }

    private fun editItem(original: JSONObject) {
        val item = JSONObject(original.toString())
        val effects = item.optJSONObject("effects") ?: JSONObject()
        val fields = listOf(
            Field("name", "名称", item.optString("name")),
            Field("nameNormal", "普通风格名称", item.optString("nameNormal")),
            Field("icon", "图标", item.optString("icon")),
            Field("category", "分类", item.optString("category", "meal"), choices = categories()),
            Field("price", "价格", item.optInt("price", 10).toString(), numeric = true),
            Field("desc", "描述", item.optString("desc"), multiline = true),
            Field("descNormal", "普通风格描述", item.optString("descNormal"), multiline = true)
        ) + effectKeys.map { key ->
            Field("effects:$key", NativeGame.statLabel(key), effects.optInt(key, 0).toString(), numeric = true)
        }
        form("编辑物品", fields) { values ->
            for (key in listOf("name", "nameNormal", "icon", "category", "desc", "descNormal")) {
                values[key]?.let { item.put(key, it) }
            }
            item.put("price", values["price"]?.toIntOrNull() ?: item.optInt("price"))
            val next = JSONObject()
            for (key in effectKeys) {
                values["effects:$key"]?.toIntOrNull()?.takeIf { it != 0 }?.let { next.put(key, it) }
            }
            item.put("effects", next)
            upsert("items", item)
            activity.toast("已保存")
            activity.refresh()
        }
    }

    private fun jobs() {
        page.section("活动 · ${NativeGame.jobs.size}")
        page.text("修改会写入 catalog.json，MOD 提供的条目以 MOD 为准。")
        page.button("新建活动") {
            val job = JSONObject()
                .put("id", "custom-job-" + System.currentTimeMillis())
                .put("name", "新活动")
                .put("nameNormal", "新活动")
                .put("kind", "work")
                .put("minutes", 10)
                .put("coin", 20)
                .put("exp", 8)
                .put("level", 1)
                .put("icon", "🧪")
                .put("desc", "")
            upsert("jobs", job)
            activity.toast("已创建，点开条目编辑")
            activity.refresh()
        }
        for (job in NativeGame.jobs) {
            val kind = mapOf("work" to "工作", "study" to "学习", "play" to "玩耍")[job.optString("kind")]
                ?: job.optString("kind")
            page.button(job.optString("icon").ifEmpty { "·" } + "  " + job.optString("name") + "　$kind · " +
                job.optInt("minutes") + " 分钟") {
                AlertDialog.Builder(activity).setTitle(job.optString("name"))
                    .setItems(arrayOf("编辑", "删除")) { _, index ->
                        if (index == 0) editJob(job) else {
                            AlertDialog.Builder(activity).setMessage("删除「${job.optString("name")}」？")
                                .setNegativeButton("取消", null)
                                .setPositiveButton("删除") { _, _ ->
                                    removeEntry("jobs", job.optString("id"))
                                    activity.refresh()
                                }.show()
                        }
                    }.show()
            }
        }
    }

    private fun editJob(original: JSONObject) {
        val job = JSONObject(original.toString())
        val kinds = linkedMapOf("work" to "工作", "study" to "学习", "play" to "玩耍")
        val fields = listOf(
            Field("name", "名称", job.optString("name")),
            Field("nameNormal", "普通风格名称", job.optString("nameNormal")),
            Field("icon", "图标", job.optString("icon")),
            Field("kind", "类型", job.optString("kind", "work"), choices = kinds),
            Field("minutes", "时长（分钟）", job.optInt("minutes", 10).toString(), numeric = true),
            Field("coin", "金币", job.optInt("coin", 20).toString(), numeric = true),
            Field("exp", "经验", job.optInt("exp", 8).toString(), numeric = true),
            Field("electron", "电子消耗", job.optInt("electron", 0).toString(), numeric = true),
            Field("satiety", "饱食消耗", job.optInt("satiety", 0).toString(), numeric = true),
            Field("mood", "心情加成", job.optInt("mood", 0).toString(), numeric = true),
            Field("level", "解锁等级", job.optInt("level", 1).toString(), numeric = true),
            Field("desc", "描述", job.optString("desc"), multiline = true),
            Field("descNormal", "普通风格描述", job.optString("descNormal"), multiline = true)
        )
        form("编辑活动", fields) { values ->
            for (key in listOf("name", "nameNormal", "icon", "kind", "desc", "descNormal")) {
                values[key]?.let { job.put(key, it) }
            }
            for (key in listOf("minutes", "coin", "exp", "electron", "satiety", "mood", "level")) {
                job.put(key, values[key]?.toIntOrNull() ?: job.optInt(key))
            }
            upsert("jobs", job)
            activity.toast("已保存")
            activity.refresh()
        }
    }

    private val effectKeys = listOf("satiety", "paraffin", "electron", "mood", "oxidation", "bond")

    private fun categories(): Map<String, String> {
        val result = linkedMapOf<String, String>()
        val labels = NativeGame.catalog.optJSONObject("categories")
        labels?.optJSONObject(if (NativeGame.normal) "normal" else "chemistry")?.let { map ->
            for (key in map.keys()) result[key] = NativeGame.categoryLabel(key)
        }
        if (result.isEmpty()) result["meal"] = "食物"
        return result
    }

    // ------------------------------------------------------------ 歌词浮窗

    private fun lyric() {
        val cfg = NativeGame.config
        page.section("歌词浮窗")
        val enabled = cfg.optBoolean("lyricEnabled", false)
        page.button("歌词浮窗 · " + if (enabled) "已开启" else "已关闭") {
            val service = PetRuntime.service
            if (service == null) activity.toast("请先启动桌宠") else service.toggleLyric()
            activity.refresh()
        }
        val preview = TextView(activity).apply {
            text = "♪ 这是歌词浮窗的预览效果"
            gravity = Gravity.CENTER
            maxLines = 1
            setPadding(page.dp(12), page.dp(12), page.dp(12), page.dp(12))
        }
        page.body.addView(preview, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(10) })
        fun repaint() = paintLyricPreview(preview, NativeGame.config)
        repaint()
        page.text("底色")
        colorRow("lyricBg", cfg.optString("lyricBg"), listOf(
            "rgba(16,20,30,0.55)", "rgba(0,0,0,0.7)", "rgba(255,255,255,0.72)", "rgba(0,0,0,0)"
        )) { repaint() }
        page.text("文字颜色")
        colorRow("lyricColor", cfg.optString("lyricColor"), listOf(
            "#ffffff", "#000000", "#ffd54a", "#6fc8ff", "#ff8fb1", "#8ef0b0"
        )) { repaint() }
        page.text("描边颜色")
        colorRow("lyricOutline", cfg.optString("lyricOutline"), listOf(
            "#000000", "#ffffff", "rgba(0,0,0,0)"
        )) { repaint() }
        val sizeLabel = page.text("字号　" + cfg.optDouble("lyricSize", 20.0).roundToInt())
        page.body.addView(SeekBar(activity).apply {
            max = 200
            progress = ((cfg.optDouble("lyricSize", 20.0) - 12) * 10).roundToInt().coerceIn(0, 200)
            progressTintList = ColorStateList.valueOf(page.colors.accent)
            thumbTintList = ColorStateList.valueOf(page.colors.accent)
            contentDescription = "歌词字号"
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) {
                    if (!fromUser) return
                    sizeLabel.text = "字号　" + (12 + value / 10.0).roundToInt()
                    preview.textSize = (12 + value / 10f).coerceIn(12f, 32f)
                }

                override fun onStartTrackingTouch(bar: SeekBar) {}
                override fun onStopTrackingTouch(bar: SeekBar) {
                    update("lyricSize", 12.0 + bar.progress / 10.0)
                    activity.refresh()
                }
            })
        })
        page.button("自定义颜色…") {
            editAnyColor(listOf("底色" to "lyricBg", "文字颜色" to "lyricColor", "描边颜色" to "lyricOutline")) { repaint() }
        }
        page.text("浮窗可拖动、点击暂停/继续、点 ✕ 关闭。也可以在长按菜单或音乐页开关。")
        page.button("打开音乐") { activity.navigate("music") }
        page.button("MOD 管理") { activity.navigate("mods") }
    }

    private fun paintLyricPreview(view: TextView, cfg: JSONObject) {
        view.textSize = cfg.optDouble("lyricSize", 20.0).toFloat().coerceIn(12f, 32f)
        view.setTextColor(parseCssColor(cfg.optString("lyricColor"), 0xFFFFFFFF.toInt()))
        view.setShadowLayer(4f, 0f, 1f, parseCssColor(cfg.optString("lyricOutline"), 0xFF000000.toInt()))
        view.background = GradientDrawable().apply {
            cornerRadius = page.dp(18).toFloat()
            setColor(parseCssColor(cfg.optString("lyricBg"), 0x8C10141E.toInt()))
        }
    }

    private fun colorRow(key: String, current: String, presets: List<String>, after: () -> Unit) {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, page.dp(2), 0, page.dp(8))
        }
        page.body.addView(row)
        for (preset in presets) {
            val color = parseCssColor(preset, 0x33333333)
            val selected = parseCssColor(current) == color
            val visibleColor = ColorUtils.compositeColors(color, page.colors.bg)
            val swatch = TextView(activity).apply {
                text = if (selected) "✓" else ""
                gravity = Gravity.CENTER
                importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO
                setTextColor(if (Color.luminance(visibleColor) > 0.18f) Color.BLACK else Color.WHITE)
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(color)
                    setStroke(page.dp(if (selected) 2 else 1), page.colors.outline)
                }
            }
            val cell = FrameLayout(activity).apply {
                contentDescription = if (Color.alpha(color) == 0) "透明" else preset
                isSelected = selected
                isFocusable = true
                setOnClickListener {
                    update(key, preset)
                    after()
                    activity.refresh()
                }
            }
            cell.addView(swatch, FrameLayout.LayoutParams(page.dp(36), page.dp(36), Gravity.CENTER))
            row.addView(cell, LinearLayout.LayoutParams(0, page.dp(48), 1f))
        }
    }

    private fun editAnyColor(keys: List<Pair<String, String>>, after: () -> Unit) {
        AlertDialog.Builder(activity).setTitle("自定义颜色")
            .setItems(keys.map { it.first }.toTypedArray()) { _, index ->
                val (label, key) = keys[index]
                val input = EditText(activity).apply {
                    setText(NativeGame.config.optString(key))
                    hint = "#rrggbb 或 rgba(r,g,b,a)"
                }
                AlertDialog.Builder(activity).setTitle("输入" + label)
                    .setView(FrameLayout(activity).apply {
                        setPadding(page.dp(20), page.dp(8), page.dp(20), 0)
                        addView(input)
                    })
                    .setNegativeButton("取消", null)
                    .setPositiveButton("保存", null).show().let { dialog ->
                        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                            val color = parseCssColor(input.text.toString())
                            if (color == null) {
                                input.error = "请输入十六进制颜色、rgb 或 rgba"
                            } else {
                                update(key, formatCssColor(color))
                                dialog.dismiss()
                                after()
                                activity.refresh()
                            }
                        }
                    }
            }.show()
    }

    private fun update(key: String, value: Any) = NativeGame.configure(JSONObject().put(key, value))

    // ------------------------------------------------------------ 高级 JSON

    private fun json() {
        val target = File(NativeGame.home, "catalog.json")
        page.section("自定义养成数据")
        page.text("直接编辑 catalog.json（物品 / 活动 / 等级 / 突发事件 / 周期表配色）。保存后立即重新加载。")
        val input = EditText(activity).apply {
            gravity = Gravity.TOP
            setTextColor(page.colors.onSurface)
            setTypeface(Typeface.MONOSPACE)
            textSize = 13f
            minLines = 6
            maxLines = 10
            isVerticalScrollBarEnabled = true
            setOnTouchListener { view, event ->
                when (event.actionMasked) {
                    android.view.MotionEvent.ACTION_DOWN ->
                        view.parent.requestDisallowInterceptTouchEvent(view.canScrollVertically(1) || view.canScrollVertically(-1))
                    android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL ->
                        view.parent.requestDisallowInterceptTouchEvent(false)
                }
                false
            }
            setText(if (target.isFile) target.readText() else "{}")
        }
        page.body.addView(input)
        page.button("保存并应用") {
            runCatching {
                val catalog = JSONObject(input.text.toString())
                for (key in listOf("items", "jobs")) {
                    if (catalog.has(key)) {
                        val entries = catalog.getJSONArray(key)
                        for (index in 0 until entries.length()) {
                            require(entries.getJSONObject(index).optString("id").isNotBlank())
                        }
                    }
                }
                saveFile(target, catalog)
                NativeGame.reloadCatalog()
            }.onSuccess {
                input.error = null
                activity.toast("已保存")
            }.onFailure {
                input.requestFocus()
                input.error = "请检查 JSON 格式和条目 ID"
            }
        }
        page.button("恢复内置数据") {
            AlertDialog.Builder(activity).setMessage("删除 catalog.json 并恢复内置物品与活动？MOD 不受影响。")
                .setNegativeButton("取消", null)
                .setPositiveButton("恢复") { _, _ ->
                    target.delete()
                    NativeGame.reloadCatalog()
                    activity.toast("已恢复内置数据")
                    activity.refresh()
                }.show()
        }
    }

    // ------------------------------------------------------------ 表单与存储

    private fun form(title: String, fields: List<Field>, save: (Map<String, String>) -> Unit) {
        val column = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(page.dp(20), page.dp(8), page.dp(20), page.dp(8))
        }
        val textEditors = linkedMapOf<String, EditText>()
        val choiceValues = linkedMapOf<String, () -> String>()
        for (field in fields) {
            column.addView(TextView(activity).apply {
                text = field.label
                textSize = 12f
                setTextColor(page.colors.onVariant)
                setPadding(0, page.dp(8), 0, page.dp(2))
            })
            val choices = field.choices
            if (choices != null) {
                var current = field.value
                val button = Button(activity).apply {
                    isAllCaps = false
                    gravity = Gravity.START or Gravity.CENTER_VERTICAL
                    text = choices[current] ?: current
                    setTextColor(page.colors.onSurface)
                    background = GradientDrawable().apply {
                        setColor(page.colors.surface2)
                        cornerRadius = page.dp(10).toFloat()
                    }
                    setOnClickListener {
                        val keys = choices.keys.toList()
                        AlertDialog.Builder(activity).setTitle(field.label)
                            .setSingleChoiceItems(choices.values.toTypedArray(), keys.indexOf(current)) { dialog, index ->
                                dialog.dismiss()
                                current = keys[index]
                                text = choices[current] ?: current
                            }.setNegativeButton("取消", null).show()
                    }
                }
                column.addView(button, LinearLayout.LayoutParams(-1, page.dp(46)))
                choiceValues[field.key] = { current }
            } else {
                val edit = EditText(activity).apply {
                    setText(field.value)
                    setSelection(length())
                    if (field.numeric) inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_SIGNED
                    if (field.multiline) {
                        minLines = 2
                        gravity = Gravity.TOP
                    } else setSingleLine(true)
                }
                column.addView(edit, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT))
                textEditors[field.key] = edit
            }
        }
        val dialog = AlertDialog.Builder(activity).setTitle(title)
            .setView(ScrollView(activity).apply { addView(column) })
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val values = linkedMapOf<String, String>()
                var invalid: EditText? = null
                for ((key, editor) in textEditors) {
                    val text = editor.text.toString().trim()
                    val field = fields.first { it.key == key }
                    if (field.numeric && text.isNotEmpty() && text.toIntOrNull() == null) {
                        editor.error = "需要整数"
                        if (invalid == null) invalid = editor
                    }
                    values[key] = text
                }
                for ((key, read) in choiceValues) values[key] = read()
                if (invalid != null) return@setOnClickListener
                save(values)
                dialog.dismiss()
            }
        }
        dialog.show()
    }

    private fun overrides(): JSONObject =
        runCatching { JSONObject(File(NativeGame.home, "catalog.json").readText()) }.getOrDefault(JSONObject())

    private fun upsert(kind: String, entry: JSONObject) {
        val id = entry.optString("id")
        if (id.isBlank()) return
        val root = overrides()
        // catalog.json 的 items/jobs 是整份列表，所以要从「内置 + 覆盖」的基线写回完整数组
        val list = (if (kind == "items") NativeGame.baseItems else NativeGame.baseJobs)
            .associateByTo(linkedMapOf()) { it.optString("id") }
        list[id] = entry
        root.put(kind, JSONArray(list.values.toList()))
        root.remove(if (kind == "items") "removeItems" else "removeJobs")
        saveCatalog(root)
    }

    private fun removeEntry(kind: String, id: String) {
        if (id.isBlank()) return
        val root = overrides()
        val list = (if (kind == "items") NativeGame.baseItems else NativeGame.baseJobs)
            .filterNot { it.optString("id") == id }
        root.put(kind, JSONArray(list))
        root.remove(if (kind == "items") "removeItems" else "removeJobs")
        saveCatalog(root)
    }

    private fun saveCatalog(root: JSONObject) {
        val target = File(NativeGame.home, "catalog.json")
        runCatching {
            saveFile(target, root)
            NativeGame.reloadCatalog()
        }.onFailure { activity.toast("保存失败：${it.message ?: "未知错误"}") }
    }

    private fun saveFile(target: File, content: JSONObject) {
        val atomic = android.util.AtomicFile(target)
        val out = atomic.startWrite()
        try {
            out.write(content.toString(2).toByteArray())
            atomic.finishWrite(out)
        } catch (err: Exception) {
            atomic.failWrite(out)
            throw err
        }
    }
}

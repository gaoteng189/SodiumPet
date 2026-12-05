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

    private val sections = linkedMapOf("items" to activity.s(R.string.editor_sec_items), "jobs" to activity.s(R.string.editor_sec_jobs), "lyric" to activity.s(R.string.editor_sec_lyric), "json" to activity.s(R.string.editor_sec_json))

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
        page.button(activity.s(R.string.editor_pick_section) + "　" + sections.getValue(section) + "　▾") {
            PetChoiceMenu.show(activity, activity.s(R.string.editor_pick_section), sections.values.toList(),
                selected = sections.keys.indexOf(section)) { index ->
                activity.navigate("editor", sections.keys.elementAt(index))
            }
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
        page.section(activity.s(R.string.editor_items_fmt, NativeGame.items.size))
        page.text(activity.s(R.string.editor_catalog_hint))
        page.button(activity.s(R.string.editor_new_item)) {
            val item = JSONObject()
                .put("id", "custom-" + System.currentTimeMillis())
                .put("name", activity.s(R.string.editor_new_item_name))
                .put("nameNormal", activity.s(R.string.editor_new_item_name))
                .put("category", "meal")
                .put("price", 10)
                .put("icon", "🧪")
                .put("desc", "")
                .put("effects", JSONObject())
            upsert("items", item)
            activity.toast(activity.s(R.string.editor_created))
            activity.refresh()
        }
        for (item in NativeGame.items) {
            page.button(item.optString("icon") + "  " + NativeGame.itemName(item) + "　◆ " + item.optInt("price")) {
                editActions(NativeGame.itemName(item), "items", item) { editItem(item) }
            }
        }
    }

    private fun editItem(original: JSONObject) {
        val item = JSONObject(original.toString())
        val effects = item.optJSONObject("effects") ?: JSONObject()
        val fields = listOf(
            Field("name", activity.s(R.string.editor_field_name), item.optString("name")),
            Field("nameNormal", activity.s(R.string.editor_field_name_normal), item.optString("nameNormal")),
            Field("icon", activity.s(R.string.editor_field_icon), item.optString("icon")),
            Field("category", activity.s(R.string.editor_field_category), item.optString("category", "meal"), choices = categories()),
            Field("price", activity.s(R.string.editor_field_price), item.optInt("price", 10).toString(), numeric = true),
            Field("desc", activity.s(R.string.editor_field_desc), item.optString("desc"), multiline = true),
            Field("descNormal", activity.s(R.string.editor_field_desc_normal), item.optString("descNormal"), multiline = true)
        ) + effectKeys.map { key ->
            Field("effects:$key", NativeGame.statLabel(key), effects.optInt(key, 0).toString(), numeric = true)
        }
        form(activity.s(R.string.editor_title_edit_item), fields) { values ->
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
            activity.toast(activity.s(R.string.editor_saved))
            activity.refresh()
        }
    }

    private fun jobs() {
        page.section(activity.s(R.string.editor_jobs_fmt, NativeGame.jobs.size))
        page.text(activity.s(R.string.editor_catalog_hint))
        page.button(activity.s(R.string.editor_new_job)) {
            val job = JSONObject()
                .put("id", "custom-job-" + System.currentTimeMillis())
                .put("name", activity.s(R.string.editor_new_job_name))
                .put("nameNormal", activity.s(R.string.editor_new_job_name))
                .put("kind", "work")
                .put("minutes", 10)
                .put("coin", 20)
                .put("exp", 8)
                .put("level", 1)
                .put("icon", "🧪")
                .put("desc", "")
            upsert("jobs", job)
            activity.toast(activity.s(R.string.editor_created))
            activity.refresh()
        }
        for (job in NativeGame.jobs) {
            val kind = mapOf("work" to activity.s(R.string.page_job_work), "study" to activity.s(R.string.page_job_study), "play" to activity.s(R.string.page_job_play))[job.optString("kind")]
                ?: job.optString("kind")
            page.button(job.optString("icon").ifEmpty { "·" } + "  " + job.optString("name") + "　$kind · " +
                activity.s(R.string.page_minutes_fmt, job.optInt("minutes"))) {
                editActions(job.optString("name"), "jobs", job) { editJob(job) }
            }
        }
    }

    private fun editActions(title: String, kind: String, entry: JSONObject, edit: () -> Unit) {
        val actions = listOf(activity.s(R.string.action_edit), activity.s(R.string.action_delete))
        PetChoiceMenu.show(activity, title, actions) { index ->
            if (index == 0) edit() else {
                AlertDialog.Builder(activity).setMessage(activity.s(R.string.editor_delete_confirm_fmt, title))
                    .setNegativeButton(activity.s(R.string.action_cancel), null)
                    .setPositiveButton(activity.s(R.string.action_delete)) { _, _ ->
                        removeEntry(kind, entry.optString("id"))
                        activity.refresh()
                    }.show()
            }
        }
    }

    private fun editJob(original: JSONObject) {
        val job = JSONObject(original.toString())
        val kinds = linkedMapOf("work" to activity.s(R.string.page_job_work), "study" to activity.s(R.string.page_job_study), "play" to activity.s(R.string.page_job_play))
        val fields = listOf(
            Field("name", activity.s(R.string.editor_field_name), job.optString("name")),
            Field("nameNormal", activity.s(R.string.editor_field_name_normal), job.optString("nameNormal")),
            Field("icon", activity.s(R.string.editor_field_icon), job.optString("icon")),
            Field("kind", activity.s(R.string.editor_field_kind), job.optString("kind", "work"), choices = kinds),
            Field("minutes", activity.s(R.string.editor_field_minutes), job.optInt("minutes", 10).toString(), numeric = true),
            Field("coin", activity.s(R.string.editor_field_coin), job.optInt("coin", 20).toString(), numeric = true),
            Field("exp", activity.s(R.string.editor_field_exp), job.optInt("exp", 8).toString(), numeric = true),
            Field("electron", activity.s(R.string.editor_field_electron), job.optInt("electron", 0).toString(), numeric = true),
            Field("satiety", activity.s(R.string.editor_field_satiety), job.optInt("satiety", 0).toString(), numeric = true),
            Field("mood", activity.s(R.string.editor_field_mood), job.optInt("mood", 0).toString(), numeric = true),
            Field("level", activity.s(R.string.editor_field_level), job.optInt("level", 1).toString(), numeric = true),
            Field("desc", activity.s(R.string.editor_field_desc), job.optString("desc"), multiline = true),
            Field("descNormal", activity.s(R.string.editor_field_desc_normal), job.optString("descNormal"), multiline = true)
        )
        form(activity.s(R.string.editor_title_edit_job), fields) { values ->
            for (key in listOf("name", "nameNormal", "icon", "kind", "desc", "descNormal")) {
                values[key]?.let { job.put(key, it) }
            }
            for (key in listOf("minutes", "coin", "exp", "electron", "satiety", "mood", "level")) {
                job.put(key, values[key]?.toIntOrNull() ?: job.optInt(key))
            }
            upsert("jobs", job)
            activity.toast(activity.s(R.string.editor_saved))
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
        if (result.isEmpty()) result["meal"] = activity.s(R.string.editor_meal)
        return result
    }

    // ------------------------------------------------------------ 歌词浮窗

    private fun lyric() {
        val cfg = NativeGame.config
        page.section(activity.s(R.string.editor_sec_lyric))
        val enabled = cfg.optBoolean("lyricEnabled", false)
        page.button(activity.s(R.string.music_lyric_fmt, activity.s(if (enabled) R.string.state_opened else R.string.state_closed))) {
            val service = PetRuntime.service
            if (service == null) activity.toast(activity.s(R.string.hint_start_pet_first)) else service.toggleLyric()
            activity.refresh()
        }
        val preview = TextView(activity).apply {
            text = activity.s(R.string.editor_lyric_preview)
            gravity = Gravity.CENTER
            maxLines = 1
            setPadding(page.dp(12), page.dp(12), page.dp(12), page.dp(12))
        }
        page.body.addView(preview, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(10) })
        fun repaint() = paintLyricPreview(preview, NativeGame.config)
        repaint()
        page.text(activity.s(R.string.editor_lyric_bg))
        colorRow("lyricBg", cfg.optString("lyricBg"), listOf(
            "rgba(16,20,30,0.55)", "rgba(0,0,0,0.7)", "rgba(255,255,255,0.72)", "rgba(0,0,0,0)"
        )) { repaint() }
        page.text(activity.s(R.string.editor_lyric_color))
        colorRow("lyricColor", cfg.optString("lyricColor"), listOf(
            "#ffffff", "#000000", "#ffd54a", "#6fc8ff", "#ff8fb1", "#8ef0b0"
        )) { repaint() }
        page.text(activity.s(R.string.editor_lyric_outline))
        colorRow("lyricOutline", cfg.optString("lyricOutline"), listOf(
            "#000000", "#ffffff", "rgba(0,0,0,0)"
        )) { repaint() }
        val sizeLabel = page.text(activity.s(R.string.editor_lyric_size_fmt, cfg.optDouble("lyricSize", 20.0).roundToInt()))
        page.body.addView(SeekBar(activity).apply {
            max = 200
            progress = ((cfg.optDouble("lyricSize", 20.0) - 12) * 10).roundToInt().coerceIn(0, 200)
            progressTintList = ColorStateList.valueOf(page.colors.accent)
            thumbTintList = ColorStateList.valueOf(page.colors.accent)
            contentDescription = activity.s(R.string.editor_lyric_size_desc)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) {
                    if (!fromUser) return
                    sizeLabel.text = activity.s(R.string.editor_lyric_size_fmt, (12 + value / 10.0).roundToInt())
                    preview.textSize = (12 + value / 10f).coerceIn(12f, 32f)
                }

                override fun onStartTrackingTouch(bar: SeekBar) {}
                override fun onStopTrackingTouch(bar: SeekBar) {
                    update("lyricSize", 12.0 + bar.progress / 10.0)
                    activity.refresh()
                }
            })
        })
        page.button(activity.s(R.string.editor_custom_color)) {
            editAnyColor(listOf(activity.s(R.string.editor_lyric_bg) to "lyricBg", activity.s(R.string.editor_lyric_color) to "lyricColor", activity.s(R.string.editor_lyric_outline) to "lyricOutline")) { repaint() }
        }
        page.text(activity.s(R.string.editor_lyric_hint))
        page.button(activity.s(R.string.editor_open_music)) { activity.navigate("music") }
        page.button(activity.s(R.string.nav_mods)) { activity.navigate("mods") }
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
                contentDescription = if (Color.alpha(color) == 0) activity.s(R.string.editor_color_transparent) else preset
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
        PetChoiceMenu.show(activity, activity.s(R.string.editor_color_title), keys.map { it.first }) { index ->
            val (label, key) = keys[index]
            val input = EditText(activity).apply {
                setText(NativeGame.config.optString(key))
                hint = activity.s(R.string.editor_color_hint)
            }
            val dialog = AlertDialog.Builder(activity).setTitle(activity.s(R.string.editor_color_input_fmt, label))
                .setView(FrameLayout(activity).apply {
                    setPadding(page.dp(20), page.dp(8), page.dp(20), 0)
                    addView(input)
                })
                .setNegativeButton(activity.s(R.string.action_cancel), null)
                .setPositiveButton(activity.s(R.string.action_save), null).show()
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val color = parseCssColor(input.text.toString())
                if (color == null) {
                    input.error = activity.s(R.string.editor_color_hex_hint)
                } else {
                    update(key, formatCssColor(color))
                    dialog.dismiss()
                    after()
                    activity.refresh()
                }
            }
        }
    }

    private fun update(key: String, value: Any) = NativeGame.configure(JSONObject().put(key, value))

    // ------------------------------------------------------------ 高级 JSON

    private fun json() {
        val target = File(NativeGame.home, "catalog.json")
        page.section(activity.s(R.string.editor_catalog_section))
        page.text(activity.s(R.string.editor_catalog_intro))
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
        page.button(activity.s(R.string.editor_apply)) {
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
                activity.toast(activity.s(R.string.editor_saved))
            }.onFailure {
                input.requestFocus()
                input.error = activity.s(R.string.editor_json_invalid)
            }
        }
        page.button(activity.s(R.string.editor_restore)) {
            AlertDialog.Builder(activity).setMessage(activity.s(R.string.editor_restore_confirm))
                .setNegativeButton(activity.s(R.string.action_cancel), null)
                .setPositiveButton(activity.s(R.string.editor_restore_action)) { _, _ ->
                    target.delete()
                    NativeGame.reloadCatalog()
                    activity.toast(activity.s(R.string.editor_restored))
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
                        PetChoiceMenu.show(activity, field.label, choices.values.toList(), selected = keys.indexOf(current)) { index ->
                            current = keys[index]
                            text = choices.getValue(current)
                        }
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
            .setNegativeButton(activity.s(R.string.action_cancel), null)
            .setPositiveButton(activity.s(R.string.action_save), null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val values = linkedMapOf<String, String>()
                var invalid: EditText? = null
                for ((key, editor) in textEditors) {
                    val text = editor.text.toString().trim()
                    val field = fields.first { it.key == key }
                    if (field.numeric && text.isNotEmpty() && text.toIntOrNull() == null) {
                        editor.error = activity.s(R.string.editor_integer_required)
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
        }.onFailure { activity.toast(activity.s(R.string.editor_save_failed_fmt, it.message ?: activity.s(R.string.editor_unknown_error))) }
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

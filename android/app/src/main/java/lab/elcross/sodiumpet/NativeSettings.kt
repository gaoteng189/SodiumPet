package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.*
import androidx.core.graphics.ColorUtils
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToInt

class NativeSettings(private val activity: UiActivity) {
    private lateinit var page: NativePage
    private val game = NativeGame
    private val saveTransfer = SaveTransfer(activity)
    private data class Category(val title: Int, val summary: Int, val icon: Int)
    private val sections = linkedMapOf(
        "graphic" to Category(R.string.sec_graphic, R.string.summary_graphic, R.drawable.ic_settings_display),
        "interact" to Category(R.string.sec_interact, R.string.summary_interact, R.drawable.ic_settings_interact),
        "text" to Category(R.string.sec_text, R.string.summary_text, R.drawable.ic_settings_text),
        "role" to Category(R.string.sec_role, R.string.summary_role, R.drawable.ic_settings_role),
        "save" to Category(R.string.sec_save, R.string.summary_save, R.drawable.ic_settings_save),
        "ai" to Category(R.string.sec_ai, R.string.summary_ai, R.drawable.ic_settings_ai),
        "kb" to Category(R.string.sec_kb, R.string.summary_kb, R.drawable.ic_settings_knowledge),
        "update" to Category(R.string.sec_update, R.string.update_current_fmt, R.drawable.ic_settings_update)
    )

    fun sectionTitle(section: String): String? = sections[section]?.let { activity.s(it.title) }

    fun show(page: NativePage, section: String) {
        this.page = page
        page.body.removeAllViews()
        when (section) {
            "graphic" -> graphics()
            "interact" -> interaction()
            "text" -> flavor()
            "role" -> roles()
            "save" -> profiles()
            "ai" -> ai()
            "kb" -> knowledge()
            "update" -> updates()
            else -> overview()
        }
    }

    private fun overview() {
        for ((key, category) in sections) {
            val summary = if (key == "update") activity.s(category.summary, Updater.currentVersion()) else activity.s(category.summary)
            val colors = page.colors
            val row = LinearLayout(activity).apply {
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = page.dp(68)
                setPaddingRelative(page.dp(16), page.dp(8), page.dp(16), page.dp(8))
                background = RippleDrawable(ColorStateList.valueOf(ColorUtils.setAlphaComponent(colors.accent, 48)),
                    GradientDrawable().apply { setColor(colors.surface); cornerRadius = page.dp(14).toFloat() }, null)
                isFocusable = true
                setOnClickListener { activity.navigate("settings", key) }
            }
            val icon = ImageView(activity).apply {
                setImageResource(category.icon)
                setColorFilter(colors.onSurface)
                setPadding(page.dp(8), page.dp(8), page.dp(8), page.dp(8))
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(ColorUtils.blendARGB(colors.surface, colors.accent, 0.22f))
                }
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
            row.addView(icon, LinearLayout.LayoutParams(page.dp(38), page.dp(38)).apply { marginEnd = page.dp(14) })
            val labels = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
            labels.addView(TextView(activity).apply {
                text = activity.s(category.title)
                textSize = 17f
                setTextColor(colors.onSurface)
            })
            labels.addView(TextView(activity).apply {
                text = summary
                textSize = 13f
                setTextColor(colors.onVariant)
            })
            row.addView(labels, LinearLayout.LayoutParams(0, -2, 1f))
            page.body.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(6) })
        }
        page.button(activity.s(R.string.settings_exit)) {
            confirm(activity.s(R.string.settings_exit_confirm), activity.s(R.string.settings_exit_action)) {
                PetRuntime.service?.quitApp()
                activity.finish()
            }
        }
    }

    private fun update(key: String, value: Any) = game.configure(JSONObject().put(key, value))
    private fun message(text: String) = Toast.makeText(activity, text, Toast.LENGTH_SHORT).show()

    private fun confirm(title: String, action: String, accepted: () -> Unit) {
        AlertDialog.Builder(activity).setTitle(title).setNegativeButton(activity.s(R.string.action_cancel), null)
            .setPositiveButton(action) { _, _ -> accepted() }.show()
    }

    private fun choose(title: String, choices: List<String>, selected: Int, accept: (Int) -> Unit) {
        PetChoiceMenu.show(activity, title, choices, selected, onPick = accept)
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
            .setNegativeButton(activity.s(R.string.action_cancel), null).setPositiveButton(activity.s(R.string.action_save), null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val next = field.text.toString().trim()
                if (next.isEmpty()) field.error = activity.s(R.string.settings_input_required_fmt, label) else {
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
        slider(activity.s(R.string.settings_scale), cfg.optDouble("scale", 0.75), 0.5, 1.5) { update("scale", it) }
        toggle(activity.s(R.string.settings_edge_snap), cfg.optBoolean("edgeSnap", true)) { update("edgeSnap", it) }
        val names = listOf(activity.s(R.string.settings_theme_dark), activity.s(R.string.settings_theme_light))
        val index = if (cfg.optString("theme") == "day") 1 else 0
        page.section(activity.s(R.string.settings_theme))
        page.button(names[index]) {
            choose(activity.s(R.string.settings_theme), names, index) {
                update("theme", if (it == 1) "day" else "night")
                activity.recreate()
            }
        }
        page.section(activity.s(R.string.settings_accent))
        val row = LinearLayout(activity)
        page.body.addView(row)
        for ((name, hex) in listOf(activity.s(R.string.settings_accent_yellow) to "#ffd54a", activity.s(R.string.settings_accent_blue) to "#6fc8ff", activity.s(R.string.settings_accent_pink) to "#ff8fb1", activity.s(R.string.settings_accent_green) to "#8ef0b0", activity.s(R.string.settings_accent_purple) to "#cf9bff")) {
            val selected = cfg.optString("accent").equals(hex, ignoreCase = true)
            val target = FrameLayout(activity).apply {
                contentDescription = activity.s(R.string.settings_accent_desc_fmt, name)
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
        toggle(activity.s(R.string.settings_eye_follow), cfg.optBoolean("eyeFollow")) { update("eyeFollow", it) }
        toggle(activity.s(R.string.settings_events), cfg.optBoolean("eventsEnabled", true)) { update("eventsEnabled", it) }
        toggle(activity.s(R.string.settings_auto_buy), cfg.optBoolean("autoBuy")) { update("autoBuy", it) }
        page.section(activity.s(R.string.settings_music_lyric))
        toggle(activity.s(R.string.settings_lyric), cfg.optBoolean("lyricEnabled", false)) { enabled ->
            val service = PetRuntime.service
            if (service == null) {
                update("lyricEnabled", enabled)
                message(activity.s(R.string.settings_lyric_after_start))
            } else update("lyricEnabled", enabled)
        }
        page.button(activity.s(R.string.settings_lyric_style)) { activity.navigate("editor", "lyric") }
        page.button(activity.s(R.string.settings_music)) { activity.navigate("music") }
        page.section(activity.s(R.string.settings_schedule))
        for ((label, key, initial) in listOf(Triple(activity.s(R.string.settings_sleep_at), "sleepAt", "23:30"), Triple(activity.s(R.string.settings_wake_at), "wakeAt", "07:30"))) {
            val value = cfg.optString(key, initial)
            page.button("$label　$value") {
                TimePickerDialog(activity, { _, hour, minute ->
                    update(key, String.format(Locale.ROOT, "%02d:%02d", hour, minute))
                    activity.refresh()
                }, value.substringBefore(':').toIntOrNull()?.coerceIn(0, 23) ?: 0,
                    value.substringAfter(':').toIntOrNull()?.coerceIn(0, 59) ?: 0, true).show()
            }
        }
    }

    private fun flavor() {
        val choices = linkedMapOf("auto" to activity.s(R.string.settings_flavor_auto), "chemistry" to activity.s(R.string.settings_flavor_chemistry), "normal" to activity.s(R.string.settings_flavor_normal))
        val key = game.config.optString("flavorMode", "auto")
        page.section(activity.s(R.string.settings_flavor))
        page.button(choices[key] ?: choices.getValue("auto")) {
            choose(activity.s(R.string.settings_flavor), choices.values.toList(), choices.keys.indexOf(key)) {
                update("flavorMode", choices.keys.elementAt(it))
                activity.refresh()
            }
        }
        page.text(activity.s(R.string.settings_flavor_hint))
    }

    private fun skins(): Map<String, String> {
        val skins = linkedMapOf("xiaona" to activity.s(R.string.settings_builtin_persona))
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
            page.section(name + if (active) activity.s(R.string.settings_current_role) else "")
            if (!active) page.button(activity.s(R.string.settings_switch_to_fmt, name)) { update("currentSkin", id); activity.refresh() }
            if (id != "xiaona") page.button(activity.s(R.string.action_rename)) {
                edit(activity.s(R.string.settings_role_name), name) { next ->
                    val manifest = File(game.home, "skins/$id/skin.json")
                    runCatching { manifest.writeText(JSONObject(manifest.readText()).put("name", next).toString(2)) }
                        .onFailure { message(activity.s(R.string.settings_role_rename_failed)) }
                    activity.refresh()
                }
            }
        }
        page.button(activity.s(R.string.settings_import_skin)) { activity.pick("skin") }
    }

    private fun profiles() {
        game.recoveryNotice?.let { page.text(it) }
        page.section(activity.s(R.string.save_backup))
        page.button(activity.s(R.string.save_export)) { saveTransfer.export() }
        page.button(activity.s(R.string.save_import)) { saveTransfer.pickBackup() }
        page.button(activity.s(R.string.save_check_legacy)) { saveTransfer.checkLegacy() }
        page.text(activity.s(R.string.save_scope))
        page.section(activity.s(R.string.save_profiles))
        for (record in game.profiles.rows()) {
            val id = record.getString("id")
            val name = record.optString("name", id)
            val active = id == game.activeProfile
            page.button(name + if (active) activity.s(R.string.settings_current_profile) else "") {
                val actions = if (active) listOf(activity.s(R.string.action_rename)) else listOf(activity.s(R.string.settings_switch), activity.s(R.string.action_rename), activity.s(R.string.action_delete))
                PetChoiceMenu.show(activity, name, actions) { i ->
                    when (actions[i]) {
                        activity.s(R.string.settings_switch) -> { game.switchProfile(id); activity.recreate() }
                        activity.s(R.string.action_rename) -> edit(activity.s(R.string.settings_profile_name), name) { game.renameProfile(id, it); activity.refresh() }
                        activity.s(R.string.action_delete) -> confirm(activity.s(R.string.settings_delete_profile_fmt, name), activity.s(R.string.action_delete)) { game.deleteProfile(id); activity.refresh() }
                    }
                }
            }
        }
        page.button(activity.s(R.string.settings_new_profile)) {
            val skins = skins()
            fun create(id: String) = edit(activity.s(R.string.settings_new_profile_name)) { game.createProfile(it, id); activity.refresh() }
            if (skins.size == 1) create(skins.keys.first()) else choose(activity.s(R.string.settings_new_profile_role), skins.values.toList(), -1) {
                create(skins.keys.elementAt(it))
            }
        }
        page.section(activity.s(R.string.settings_birthday))
        val birthday = game.state.optString("birthday")
        page.button(birthday.ifEmpty { activity.s(R.string.settings_set_birthday) }) {
            DatePickerDialog(activity, { _, _, month, day ->
                message(game.action("birthday:set", String.format(Locale.ROOT, "%02d-%02d", month + 1, day)))
                activity.refresh()
            }, 2000, (birthday.substringBefore('-').toIntOrNull() ?: 1) - 1, birthday.substringAfter('-').toIntOrNull() ?: 1).show()
        }
        page.text(activity.s(R.string.settings_birthday_hint))
        page.section(activity.s(R.string.settings_extensions))
        page.button(activity.s(R.string.settings_mods)) { activity.navigate("mods") }
        page.text(activity.s(R.string.settings_mods_hint))
    }

    private fun ai() {
        val key = game.profileKey("llm")
        val cfg = (game.read(key) as? JSONObject)?.let { JSONObject(it.toString()) } ?: JSONObject()
        val personas = cfg.optJSONArray("personas") ?: JSONArray().put(JSONObject().put("id", "xiaona")
            .put("name", activity.s(R.string.settings_builtin_persona)).put("builtin", true).put("prompt", ""))
        val cards = personas.rows()
        val card = cards.find { it.optString("id") == cfg.optString("activePersona") } ?: cards.firstOrNull()
        fun storeCards(next: JSONArray, active: String) {
            val latest = (game.read(key) as? JSONObject) ?: JSONObject()
            game.write(key, latest.put("personas", next).put("activePersona", active))
            activity.refresh()
        }
        page.section(activity.s(R.string.settings_persona_cards))
        if (card != null) {
            page.button(card.optString("name")) {
                choose(activity.s(R.string.settings_current_persona), cards.map { it.optString("name") }, cards.indexOf(card)) {
                    storeCards(personas, cards[it].getString("id"))
                }
            }
            if (!card.optBoolean("builtin") && card.optString("id") != "xiaona") {
                page.button(activity.s(R.string.settings_edit_persona_content)) {
                    edit(activity.s(R.string.settings_persona_content), card.optString("prompt"), multiline = true) {
                        card.put("prompt", it); storeCards(personas, card.getString("id"))
                    }
                }
                page.button(activity.s(R.string.settings_rename_persona)) {
                    edit(activity.s(R.string.settings_persona_name), card.optString("name")) {
                        card.put("name", it); storeCards(personas, card.getString("id"))
                    }
                }
                if (cards.size > 1) page.button(activity.s(R.string.settings_delete_persona)) {
                    confirm(activity.s(R.string.settings_delete_persona_confirm), activity.s(R.string.action_delete)) {
                        personas.remove(cards.indexOf(card))
                        storeCards(personas, personas.getJSONObject(0).getString("id"))
                    }
                }
            }
        }
        page.button(activity.s(R.string.settings_new_persona)) {
            edit(activity.s(R.string.settings_persona_name)) { name ->
                edit(activity.s(R.string.settings_persona_content), multiline = true) { prompt ->
                    val id = UUID.randomUUID().toString()
                    storeCards(personas.put(JSONObject().put("id", id).put("name", name).put("prompt", prompt)), id)
                }
            }
        }
        page.section(activity.s(R.string.settings_ai))
        toggle(activity.s(R.string.settings_ai_enabled), cfg.optBoolean("enabled", true)) {
            cfg.put("enabled", it)
            game.write(key, cfg)
        }
        toggle(activity.s(R.string.settings_ai_web_search), cfg.optBoolean("webSearch", true)) {
            cfg.put("webSearch", it)
            game.write(key, cfg)
        }
        page.button(activity.s(R.string.settings_ai_config)) { editAi(cfg, key) }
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
        val name = field(activity.s(R.string.settings_ai_user_name), cfg.optString("userName"), InputType.TYPE_CLASS_TEXT)
        val url = field(activity.s(R.string.settings_ai_base_url), cfg.optString("baseUrl", "https://api.deepseek.com"),
            InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        val model = field(activity.s(R.string.settings_ai_model), cfg.optString("model", "deepseek-chat"), InputType.TYPE_CLASS_TEXT)
        val secret = field(activity.s(R.string.settings_ai_key), "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        if (cfg.optString("apiKey").isNotEmpty()) secret.hint = activity.s(R.string.settings_ai_key_saved)
        val temperature = field(activity.s(R.string.settings_ai_temperature), cfg.optDouble("temperature", 0.9).toString(),
            InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val efforts = listOf("", "low", "medium", "high")
        var effort = cfg.optString("reasoningEffort").takeIf { it in efforts } ?: ""
        body.addView(TextView(activity).apply {
            text = activity.s(R.string.settings_ai_effort)
            setPadding(0, page.dp(8), 0, 0)
        })
        val effortLabels = efforts.map { label ->
            if (label.isEmpty()) activity.s(R.string.settings_ai_effort_default) else label
        }.toTypedArray()
        val effortPicker = Spinner(activity).apply {
            adapter = ArrayAdapter(activity, android.R.layout.simple_spinner_item, effortLabels)
                .also { it.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item) }
            setSelection(efforts.indexOf(effort))
            contentDescription = activity.s(R.string.settings_ai_effort)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    effort = efforts[position]
                }
                override fun onNothingSelected(parent: AdapterView<*>?) = Unit
            }
        }
        body.addView(effortPicker)
        val dialog = AlertDialog.Builder(activity).setTitle(activity.s(R.string.settings_ai_dialog)).setView(ScrollView(activity).apply { addView(body) })
            .setNegativeButton(activity.s(R.string.action_cancel), null).setPositiveButton(activity.s(R.string.action_save), null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val temp = temperature.text.toString().toDoubleOrNull()
                if (temp == null || temp !in 0.2..1.4) {
                    temperature.error = activity.s(R.string.settings_ai_temperature_error)
                    return@setOnClickListener
                }
                cfg.put("userName", name.text.toString().trim()).put("baseUrl", url.text.toString().trim())
                    .put("model", model.text.toString().trim()).put("temperature", temp)
                    .put("reasoningEffort", effort)
                if (secret.text.isNotEmpty()) cfg.put("apiKey", secret.text.toString().trim())
                game.write(key, cfg)
                dialog.dismiss()
                message(activity.s(R.string.settings_ai_saved))
            }
        }
        dialog.show()
    }

    private fun updates() {
        val version = page.section(activity.s(R.string.update_current_fmt, Updater.currentVersion()))
        page.button(activity.s(R.string.update_check)) {
            UpdateFlow(activity).checkWithFeedback { version.isAttachedToWindow }
        }
        toggle(activity.s(R.string.update_auto), Updater.autoCheck(activity)) { Updater.setAutoCheck(activity, it) }
        page.text(activity.s(R.string.update_hint))
    }

    private fun knowledge() {
        val entries = File(game.home, "kb").listFiles().orEmpty().filter { it.isFile }.sortedBy { it.name }
        if (entries.isEmpty()) page.text(activity.s(R.string.settings_kb_empty))
        for (file in entries) {
            page.button(file.name) {
                confirm(activity.s(R.string.settings_kb_delete_fmt, file.name), activity.s(R.string.action_delete)) {
                    if (!file.delete()) message(activity.s(R.string.settings_delete_failed))
                    activity.refresh()
                }
            }
        }
    }
}

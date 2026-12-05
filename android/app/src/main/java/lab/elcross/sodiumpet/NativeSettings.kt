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
    private val sections = linkedMapOf("graphic" to activity.s(R.string.sec_graphic), "interact" to activity.s(R.string.sec_interact), "text" to activity.s(R.string.sec_text),
        "role" to activity.s(R.string.sec_role), "save" to activity.s(R.string.sec_save), "ai" to "AI", "kb" to activity.s(R.string.sec_kb),
        "update" to activity.s(R.string.sec_update))

    fun show(page: NativePage, section: String = currentSection) {
        this.page = page
        currentSection = section.takeIf { it in sections } ?: "graphic"
        page.body.removeAllViews()
        page.button(activity.s(R.string.settings_pick_section) + "　" + sections.getValue(currentSection) + "　▾") {
            choose(activity.s(R.string.settings_pick_section), sections.values.toList(), sections.keys.indexOf(currentSection)) {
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
            "update" -> updates()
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

    private fun edit(label: String, value: String = "", multiline: Boolean = false, mask: Boolean = false, allowEmpty: Boolean = false,
                     accept: (String) -> Unit) {
        val field = EditText(activity).apply {
            setSingleLine(!multiline)
            if (multiline) { minLines = 3; maxLines = 8 }
            if (mask) inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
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
                if (next.isEmpty() && !allowEmpty) field.error = activity.s(R.string.settings_input_required_fmt, label) else {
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
                    show(page)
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
                show(page)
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
            if (!active) page.button(activity.s(R.string.settings_switch_to_fmt, name)) { update("currentSkin", id); show(page) }
            if (id != "xiaona") page.button(activity.s(R.string.action_rename)) {
                edit(activity.s(R.string.settings_role_name), name) { next ->
                    val manifest = File(game.home, "skins/$id/skin.json")
                    runCatching { manifest.writeText(JSONObject(manifest.readText()).put("name", next).toString(2)) }
                        .onFailure { message(activity.s(R.string.settings_role_rename_failed)) }
                    show(page)
                }
            }
        }
        page.button(activity.s(R.string.settings_import_skin)) { activity.pick("skin") }
    }

    private fun profiles() {
        for (record in game.profiles.rows()) {
            val id = record.getString("id")
            val name = record.optString("name", id)
            val active = id == game.activeProfile
            page.button(name + if (active) activity.s(R.string.settings_current_profile) else "") {
                val actions = if (active) listOf(activity.s(R.string.action_rename)) else listOf(activity.s(R.string.settings_switch), activity.s(R.string.action_rename), activity.s(R.string.action_delete))
                PetChoiceMenu.show(activity, name, actions) { i ->
                    when (actions[i]) {
                        activity.s(R.string.settings_switch) -> { game.switchProfile(id); activity.recreate() }
                        activity.s(R.string.action_rename) -> edit(activity.s(R.string.settings_profile_name), name) { game.renameProfile(id, it); show(page) }
                        activity.s(R.string.action_delete) -> confirm(activity.s(R.string.settings_delete_profile_fmt, name), activity.s(R.string.action_delete)) { game.deleteProfile(id); show(page) }
                    }
                }
            }
        }
        page.button(activity.s(R.string.settings_new_profile)) {
            val skins = skins()
            fun create(id: String) = edit(activity.s(R.string.settings_new_profile_name)) { game.createProfile(it, id); show(page) }
            if (skins.size == 1) create(skins.keys.first()) else choose(activity.s(R.string.settings_new_profile_role), skins.values.toList(), -1) {
                create(skins.keys.elementAt(it))
            }
        }
        page.section(activity.s(R.string.settings_birthday))
        val birthday = game.state.optString("birthday")
        page.button(birthday.ifEmpty { activity.s(R.string.settings_set_birthday) }) {
            DatePickerDialog(activity, { _, _, month, day ->
                message(game.action("birthday:set", String.format(Locale.ROOT, "%02d-%02d", month + 1, day)))
                show(page)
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
            show(page)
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
                if (secret.text.isNotEmpty()) cfg.put("apiKey", secret.text.toString().trim())
                game.write(key, cfg)
                dialog.dismiss()
                message(activity.s(R.string.settings_ai_saved))
            }
        }
        dialog.show()
    }

    private fun updates() {
        page.section(activity.s(R.string.update_current_fmt, Updater.currentVersion()))
        page.button(activity.s(R.string.update_check)) { UpdateFlow(activity).checkWithFeedback() }
        toggle(activity.s(R.string.update_auto), Updater.autoCheck(activity)) { Updater.setAutoCheck(activity, it) }
        page.button(activity.s(R.string.update_server) + "　" + Updater.server(activity)) {
            edit(activity.s(R.string.update_server), Updater.server(activity)) { Updater.setServer(activity, it); show(page) }
        }
        page.button(activity.s(R.string.update_token) + if (Updater.token(activity).isEmpty()) "" else "　✓") {
            edit(activity.s(R.string.update_token_saved), "", mask = true, allowEmpty = true) {
                if (it.isNotEmpty()) Updater.setToken(activity, it)
                show(page)
            }
        }
        page.text(activity.s(R.string.update_hint))
    }

    private fun knowledge() {
        val entries = File(game.home, "kb").listFiles().orEmpty().filter { it.isFile }.sortedBy { it.name }
        if (entries.isEmpty()) page.text(activity.s(R.string.settings_kb_empty))
        for (file in entries) {
            page.button(file.name) {
                confirm(activity.s(R.string.settings_kb_delete_fmt, file.name), activity.s(R.string.action_delete)) {
                    if (!file.delete()) message(activity.s(R.string.settings_delete_failed))
                    show(page)
                }
            }
        }
    }
}

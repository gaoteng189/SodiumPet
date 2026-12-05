package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.widget.Toast
import org.json.JSONObject
import java.io.File

/** MOD 管理：导入、启停、删除 mods 目录里的 JSON，并展示校验结果。 */
class NativeMods(private val activity: UiActivity) {
    private lateinit var page: NativePage

    private fun dir(): File = File(NativeGame.home, "mods").apply { mkdirs() }

    private fun files(): List<File> = dir().listFiles()
        ?.filter { it.isFile && (it.extension.equals("json", true) || it.name.endsWith(".json.disabled", true)) }
        ?.sortedBy { it.name.lowercase() }
        .orEmpty()

    private fun enabled(file: File) = file.name.endsWith(".json", true)

    private fun displayName(file: File) = file.name.removeSuffix(".disabled").removeSuffix(".json")

    fun show(page: NativePage, @Suppress("UNUSED_PARAMETER") argument: String = "") {
        this.page = page
        val mods = files()
        val disabled = mods.count { !enabled(it) }
        val failed = mods.count { it.name in NativeGame.modErrors }
        val active = mods.size - disabled - failed
        page.section(
            if (failed > 0) activity.s(R.string.mods_section_failed_fmt, active, disabled, failed)
            else activity.s(R.string.mods_section_fmt, active, disabled)
        )
        page.text(activity.s(R.string.mods_intro))

        if (NativeGame.modErrors.isNotEmpty()) {
            page.section(activity.s(R.string.mods_load_failed))
            for ((name, reason) in NativeGame.modErrors) {
                page.text("$name：$reason")
            }
        }

        if (mods.isEmpty()) page.text(activity.s(R.string.mods_empty))
        for (file in mods) {
            val summary = summary(file)
            val state = when {
                file.name in NativeGame.modErrors -> activity.s(R.string.mods_state_failed)
                enabled(file) -> activity.s(R.string.state_enabled)
                else -> activity.s(R.string.state_disabled)
            }
            page.button(displayName(file) + "　·　" + state + (summary?.let { "　$it" } ?: "")) {
                val actions = mutableListOf(activity.s(R.string.mods_detail))
                actions.add(if (enabled(file)) activity.s(R.string.mods_disable) else activity.s(R.string.mods_enable))
                actions.add(activity.s(R.string.action_delete))
                PetChoiceMenu.show(activity, displayName(file), actions) { index ->
                    when (index) {
                        0 -> details(file)
                        1 -> toggle(file)
                        else -> confirmDelete(file)
                    }
                }
            }
        }

        page.section(activity.s(R.string.mods_actions))
        page.button(activity.s(R.string.mods_import)) { activity.pick("mod") }
        page.button(activity.s(R.string.mods_example)) { writeExample() }
        page.button(activity.s(R.string.action_reload)) {
            NativeGame.reloadCatalog()
            activity.toast(
                if (NativeGame.modErrors.isEmpty()) activity.s(R.string.mods_reloaded)
                else activity.s(R.string.mods_reload_failed_fmt, NativeGame.modErrors.size)
            )
            activity.refresh()
        }
        page.text(activity.s(R.string.mods_disable_hint))
    }

    private fun summary(file: File): String? {
        val mod = runCatching { JSONObject(file.readText()) }.getOrNull() ?: return null
        val parts = mutableListOf<String>()
        val items = mod.optJSONArray("items")?.length() ?: 0
        val jobs = mod.optJSONArray("jobs")?.length() ?: 0
        val removeItems = mod.optJSONArray("removeItems")?.length() ?: 0
        val removeJobs = mod.optJSONArray("removeJobs")?.length() ?: 0
        if (items > 0) parts.add(activity.s(R.string.mods_sum_items_fmt, items))
        if (jobs > 0) parts.add(activity.s(R.string.mods_sum_jobs_fmt, jobs))
        if (removeItems > 0) parts.add(activity.s(R.string.mods_sum_remove_items_fmt, removeItems))
        if (removeJobs > 0) parts.add(activity.s(R.string.mods_sum_remove_jobs_fmt, removeJobs))
        if (mod.optJSONObject("levels") != null) parts.add(activity.s(R.string.mods_sum_levels))
        return parts.takeIf { it.isNotEmpty() }?.joinToString(" · ")
    }

    private fun details(file: File) {
        val text = runCatching { JSONObject(file.readText()).toString(2) }
            .getOrElse { activity.s(R.string.mods_read_failed_fmt, it.message.orEmpty()) }
        AlertDialog.Builder(activity).setTitle(displayName(file))
            .setMessage(text.take(4000))
            .setPositiveButton(activity.s(R.string.action_close), null).show()
    }

    private fun toggle(file: File) {
        val target = if (enabled(file)) {
            File(file.parentFile, file.name + ".disabled")
        } else {
            File(file.parentFile, file.name.dropLast(".disabled".length))
        }
        if (target.exists()) {
            activity.toast(activity.s(R.string.mods_toggle_conflict))
            return
        }
        if (!file.renameTo(target)) {
            activity.toast(activity.s(R.string.mods_rename_failed))
            return
        }
        NativeGame.reloadCatalog()
        activity.toast(NativeGame.modErrors[target.name]?.let { activity.s(R.string.mods_load_failed_detail_fmt, it) }
            ?: if (enabled(target)) activity.s(R.string.state_enabled) else activity.s(R.string.state_disabled))
        activity.refresh()
    }

    private fun confirmDelete(file: File) {
        AlertDialog.Builder(activity).setMessage(activity.s(R.string.mods_delete_confirm_fmt, displayName(file)))
            .setNegativeButton(activity.s(R.string.action_cancel), null)
            .setPositiveButton(activity.s(R.string.action_delete)) { _, _ ->
                if (file.delete()) {
                    NativeGame.reloadCatalog()
                    activity.toast(activity.s(R.string.mods_deleted))
                } else {
                    activity.toast(activity.s(R.string.mods_delete_failed))
                }
                activity.refresh()
            }.show()
    }

    private fun writeExample() {
        var target = File(dir(), "example-mod.json")
        var index = 2
        while (target.exists()) {
            target = File(dir(), "example-mod-$index.json")
            index++
        }
        val mod = JSONObject()
            .put("name", "示例 MOD：柠檬气泡水")
            .put("author", "SodiumPet")
            .put(
                "items",
                org.json.JSONArray().put(
                    JSONObject()
                        .put("id", "mod-soda")
                        .put("icon", "🥤")
                        .put("name", "柠檬气泡水")
                        .put("nameNormal", "柠檬汽水")
                        .put("category", "drink")
                        .put("price", 6)
                        .put("desc", "实验室自制，酸得很清醒")
                        .put("descNormal", "酸酸甜甜，气很足")
                        .put("effects", JSONObject().put("paraffin", 18).put("mood", 4))
                )
            )
            .put(
                "jobs",
                org.json.JSONArray().put(
                    JSONObject()
                        .put("id", "mod-soda-run")
                        .put("icon", "🥤")
                        .put("name", "取气泡水")
                        .put("nameNormal", "跑腿买汽水")
                        .put("kind", "work")
                        .put("minutes", 5)
                        .put("coin", 15)
                        .put("exp", 5)
                        .put("electron", 3)
                        .put("satiety", 1)
                        .put("mood", 1)
                        .put("level", 1)
                        .put("desc", "顺手带一瓶回来")
                        .put("descNormal", "顺便给自己也买一瓶")
                )
            )
        runCatching { target.writeText(mod.toString(2)) }
            .onSuccess {
                NativeGame.reloadCatalog()
                Toast.makeText(activity, activity.s(R.string.mods_generated_fmt, target.name), Toast.LENGTH_SHORT).show()
            }
            .onFailure { Toast.makeText(activity, activity.s(R.string.mods_write_failed_fmt, it.message.orEmpty()), Toast.LENGTH_SHORT).show() }
        activity.refresh()
    }
}

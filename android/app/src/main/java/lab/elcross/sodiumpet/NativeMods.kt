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
        page.section("MOD · $active 启用 / $disabled 停用" + if (failed > 0) " / $failed 失败" else "")
        page.text("MOD 是 JSON 文件，放在应用私有目录 mods/ 下。支持新增或覆盖 items / jobs，删除条目用 removeItems / removeJobs，改等级说明用 levels。改完点条目里的「启用」或「重新加载」即可生效。")

        if (NativeGame.modErrors.isNotEmpty()) {
            page.section("加载失败")
            for ((name, reason) in NativeGame.modErrors) {
                page.text("$name：$reason")
            }
        }

        if (mods.isEmpty()) page.text("还没有 MOD。可以导入现成文件，或生成一个示例。")
        for (file in mods) {
            val summary = summary(file)
            val state = when {
                file.name in NativeGame.modErrors -> "加载失败"
                enabled(file) -> "已启用"
                else -> "已停用"
            }
            page.button(displayName(file) + "　·　" + state + (summary?.let { "　$it" } ?: "")) {
                val actions = mutableListOf("详情")
                actions.add(if (enabled(file)) "停用" else "启用")
                actions.add("删除")
                AlertDialog.Builder(activity).setTitle(displayName(file))
                    .setItems(actions.toTypedArray()) { _, index ->
                        when (actions[index]) {
                            "详情" -> details(file)
                            "启用", "停用" -> toggle(file)
                            "删除" -> confirmDelete(file)
                        }
                    }.show()
            }
        }

        page.section("操作")
        page.button("导入 MOD 文件") { activity.pick("mod") }
        page.button("生成示例 MOD") { writeExample() }
        page.button("重新加载") {
            NativeGame.reloadCatalog()
            activity.toast(
                if (NativeGame.modErrors.isEmpty()) "已重新加载 MOD" else "有 ${NativeGame.modErrors.size} 个 MOD 加载失败"
            )
            activity.refresh()
        }
        page.text("停用只是把文件名加上 .disabled，文件本身不会被删除。")
    }

    private fun summary(file: File): String? {
        val mod = runCatching { JSONObject(file.readText()) }.getOrNull() ?: return null
        val parts = mutableListOf<String>()
        val items = mod.optJSONArray("items")?.length() ?: 0
        val jobs = mod.optJSONArray("jobs")?.length() ?: 0
        val removeItems = mod.optJSONArray("removeItems")?.length() ?: 0
        val removeJobs = mod.optJSONArray("removeJobs")?.length() ?: 0
        if (items > 0) parts.add("物品 +$items")
        if (jobs > 0) parts.add("活动 +$jobs")
        if (removeItems > 0) parts.add("删除物品 $removeItems")
        if (removeJobs > 0) parts.add("删除活动 $removeJobs")
        if (mod.optJSONObject("levels") != null) parts.add("等级说明")
        return parts.takeIf { it.isNotEmpty() }?.joinToString(" · ")
    }

    private fun details(file: File) {
        val text = runCatching { JSONObject(file.readText()).toString(2) }.getOrElse { "无法读取：${it.message}" }
        AlertDialog.Builder(activity).setTitle(displayName(file))
            .setMessage(text.take(4000))
            .setPositiveButton("关闭", null).show()
    }

    private fun toggle(file: File) {
        val target = if (enabled(file)) {
            File(file.parentFile, file.name + ".disabled")
        } else {
            File(file.parentFile, file.name.dropLast(".disabled".length))
        }
        if (target.exists()) {
            activity.toast("已有同名 MOD，无法切换状态")
            return
        }
        if (!file.renameTo(target)) {
            activity.toast("重命名失败，请检查文件是否被占用")
            return
        }
        NativeGame.reloadCatalog()
        activity.toast(NativeGame.modErrors[target.name]?.let { "加载失败：$it" }
            ?: if (enabled(target)) "已启用" else "已停用")
        activity.refresh()
    }

    private fun confirmDelete(file: File) {
        AlertDialog.Builder(activity).setMessage("删除 MOD「${displayName(file)}」？此操作不可撤销。")
            .setNegativeButton("取消", null)
            .setPositiveButton("删除") { _, _ ->
                if (file.delete()) {
                    NativeGame.reloadCatalog()
                    activity.toast("已删除")
                } else {
                    activity.toast("删除失败")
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
                Toast.makeText(activity, "已生成 ${target.name}", Toast.LENGTH_SHORT).show()
            }
            .onFailure { Toast.makeText(activity, "写入失败：${it.message}", Toast.LENGTH_SHORT).show() }
        activity.refresh()
    }
}

package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.content.Intent
import android.graphics.BitmapFactory
import android.webkit.MimeTypeMap
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class NativeLibrary(private val activity: UiActivity) {
    private var favorites = false
    private lateinit var page: NativePage

    fun show(page: NativePage, route: String) {
        this.page = page
        when (route) {
            "photos" -> photos()
            else -> files()
        }
    }

    private fun list(kind: String) = (NativeGame.read(NativeGame.profileKey(kind)) as? JSONArray)?.rows().orEmpty()
    private fun save(kind: String, entries: List<JSONObject>) {
        NativeGame.write(NativeGame.profileKey(kind), JSONArray(entries))
        activity.refresh()
    }
    private fun file(folder: String, name: String): File? {
        val dir = File(NativeGame.home, folder)
        return File(dir,name).takeIf { it.canonicalFile.parentFile == dir.canonicalFile && it.isFile }
    }
    private fun open(file: File) {
        val uri = FileProvider.getUriForFile(activity, activity.packageName + ".files", file)
        val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri,type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { activity.startActivity(intent) }.onFailure { activity.toast(activity.s(R.string.lib_open_failed)) }
    }
    private fun delete(kind: String, entry: JSONObject, target: File?) {
        AlertDialog.Builder(activity).setMessage(activity.s(R.string.lib_delete_confirm)).setNegativeButton(activity.s(R.string.action_cancel),null)
            .setPositiveButton(activity.s(R.string.action_delete)) { _,_ ->
                if (target != null && !target.delete()) activity.toast(activity.s(R.string.mods_delete_failed))
                else save(kind,list(kind).filterNot { it.toString() == entry.toString() })
            }.show()
    }
    private fun photos() {
        page.button(activity.s(R.string.lib_take_photo)) {
            val service = PetRuntime.service
            if (service == null) activity.toast(activity.s(R.string.hint_start_pet_first)) else service.capturePhoto { name ->
                if (name == null) activity.toast(activity.s(R.string.lib_capture_failed))
                else save("photos", listOf(JSONObject().put("id",name).put("file",name).put("at",System.currentTimeMillis())
                    .put("category","默认").put("favorite",false)) + list("photos"))
            }
        }
        page.button(activity.s(R.string.lib_import_photo)) { activity.pick("photos") }
        page.button(if (favorites) activity.s(R.string.lib_show_all) else activity.s(R.string.lib_only_favorites)) { favorites = !favorites; activity.refresh() }
        val entries = list("photos").filter { !favorites || it.optBoolean("favorite") }
        if (entries.isEmpty()) page.text(if (favorites) activity.s(R.string.lib_no_favorite_photos) else activity.s(R.string.lib_no_photos))
        for (entry in entries) {
            val name = entry.optString("file")
            val image = file("photos",name) ?: continue
            val view = ImageView(activity).apply {
                adjustViewBounds = true
                contentDescription = entry.optString("original",name)
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(image.path,bounds)
                val options = BitmapFactory.Options().apply {
                    var sample = 1
                    while (maxOf(bounds.outWidth,bounds.outHeight) / sample > 450) sample *= 2
                    inSampleSize = sample
                }
                setImageBitmap(BitmapFactory.decodeFile(image.path,options))
                setOnClickListener { open(image) }
            }
            page.body.addView(view,LinearLayout.LayoutParams(-1,page.dp(128)))
            page.button(entry.optString("category","默认") + if (entry.optBoolean("favorite")) "  ★" else "  ·  " + activity.s(R.string.lib_manage_photos)) {
                val options = listOf(
                    activity.s(R.string.action_open),
                    activity.s(if (entry.optBoolean("favorite")) R.string.lib_unfavorite else R.string.lib_favorite),
                    activity.s(R.string.lib_edit_category),
                    activity.s(R.string.action_delete)
                )
                PetChoiceMenu.show(activity, entry.optString("original", name), options) { index ->
                    when (index) {
                        0 -> open(image)
                        1 -> {
                            entry.put("favorite", !entry.optBoolean("favorite"))
                            save("photos", list("photos"))
                        }
                        2 -> {
                            val input = EditText(activity).apply { setText(entry.optString("category", "默认")) }
                            AlertDialog.Builder(activity).setTitle(activity.s(R.string.lib_category)).setView(input)
                                .setPositiveButton(activity.s(R.string.action_save)) { _, _ ->
                                    entry.put("category", input.text.toString().ifBlank { "默认" })
                                    save("photos", list("photos"))
                                }.setNegativeButton(activity.s(R.string.action_cancel), null).show()
                        }
                        3 -> delete("photos", entry, image)
                    }
                }
            }
        }
    }
    private fun files() {
        page.button(activity.s(R.string.lib_import_file)) { activity.pick("files") }
        page.button(activity.s(R.string.lib_open_gallery)) { activity.navigate("photos") }
        page.button(activity.s(R.string.lib_music)) { activity.navigate("music") }
        page.button(activity.s(R.string.lib_edit_data)) { activity.navigate("editor") }
        val entries = list("files")
        if (entries.isEmpty()) page.text(activity.s(R.string.lib_no_files))
        for (entry in entries) {
            val target = file("files",entry.optString("name")) ?: continue
            page.button(entry.optString("original",target.name)) {
                val options = mutableListOf(activity.s(R.string.action_open))
                if (target.extension.lowercase() in setOf("txt","md")) options.add(activity.s(R.string.lib_save_to_kb))
                options.add(activity.s(R.string.action_delete))
                PetChoiceMenu.show(activity, entry.optString("original", target.name), options) { index ->
                    when (options[index]) {
                        activity.s(R.string.action_open) -> open(target)
                        activity.s(R.string.lib_save_to_kb) -> {
                            val dir = File(NativeGame.home,"kb").apply { mkdirs() }
                            runCatching { target.copyTo(File(dir,target.name),overwrite = true) }
                                .onSuccess { activity.toast(activity.s(R.string.lib_added_kb)) }.onFailure { activity.toast(activity.s(R.string.lib_save_failed)) }
                        }
                        activity.s(R.string.action_delete) -> delete("files", entry, target)
                    }
                }
            }
        }
        val workspace = File(NativeGame.home,"workspace").listFiles()?.filter { it.isFile }.orEmpty()
        if (workspace.isNotEmpty()) page.section(activity.s(R.string.lib_workspace))
        for (target in workspace) page.button(target.name) { open(target) }
    }
}

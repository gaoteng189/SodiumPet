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
        runCatching { activity.startActivity(intent) }.onFailure { activity.toast("没有可以打开这种文件的应用") }
    }
    private fun delete(kind: String, entry: JSONObject, target: File?) {
        AlertDialog.Builder(activity).setMessage("删除这项资料？").setNegativeButton("取消",null)
            .setPositiveButton("删除") { _,_ ->
                if (target != null && !target.delete()) activity.toast("删除失败")
                else save(kind,list(kind).filterNot { it.toString() == entry.toString() })
            }.show()
    }
    private fun photos() {
        page.button("为桌宠拍照") {
            val service = PetRuntime.service
            if (service == null) activity.toast("请先启动桌宠") else service.capturePhoto { name ->
                if (name == null) activity.toast("未能拍到角色，请稍后重试")
                else save("photos", listOf(JSONObject().put("id",name).put("file",name).put("at",System.currentTimeMillis())
                    .put("category","默认").put("favorite",false)) + list("photos"))
            }
        }
        page.button("导入照片") { activity.pick("photos") }
        page.button(if (favorites) "显示全部" else "只看收藏") { favorites = !favorites; activity.refresh() }
        val entries = list("photos").filter { !favorites || it.optBoolean("favorite") }
        if (entries.isEmpty()) page.text(if (favorites) "还没有收藏的照片" else "图库里还没有照片")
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
            page.button(entry.optString("category","默认") + if (entry.optBoolean("favorite")) "  ★" else "  ·  管理照片") {
                val options = arrayOf("打开",if (entry.optBoolean("favorite")) "取消收藏" else "收藏","修改分类","删除")
                AlertDialog.Builder(activity).setItems(options) { _, i -> when(i) {
                    0 -> open(image)
                    1 -> { entry.put("favorite",!entry.optBoolean("favorite")); save("photos",list("photos")) }
                    2 -> { val input = EditText(activity).apply { setText(entry.optString("category","默认")) }
                        AlertDialog.Builder(activity).setTitle("分类").setView(input).setPositiveButton("保存") { _,_ ->
                            entry.put("category",input.text.toString().ifBlank { "默认" }); save("photos",list("photos"))
                        }.setNegativeButton("取消",null).show() }
                    3 -> delete("photos",entry,image)
                } }.show()
            }
        }
    }
    private fun files() {
        page.button("导入文件") { activity.pick("files") }
        page.button("打开图库") { activity.navigate("photos") }
        page.button("音乐") { activity.navigate("music") }
        page.button("编辑资料") { activity.navigate("editor") }
        val entries = list("files")
        if (entries.isEmpty()) page.text("尚未导入文件")
        for (entry in entries) {
            val target = file("files",entry.optString("name")) ?: continue
            page.button(entry.optString("original",target.name)) {
                val options = mutableListOf("打开")
                if (target.extension.lowercase() in setOf("txt","md")) options.add("存知识库")
                options.add("删除")
                AlertDialog.Builder(activity).setItems(options.toTypedArray()) { _,i -> when(options[i]) {
                    "打开" -> open(target)
                    "存知识库" -> {
                        val dir = File(NativeGame.home,"kb").apply { mkdirs() }
                        runCatching { target.copyTo(File(dir,target.name),overwrite = true) }
                            .onSuccess { activity.toast("已加入知识库") }.onFailure { activity.toast("保存失败") }
                    }
                    "删除" -> delete("files",entry,target)
                } }.show()
            }
        }
        val workspace = File(NativeGame.home,"workspace").listFiles()?.filter { it.isFile }.orEmpty()
        if (workspace.isNotEmpty()) page.section("工作区")
        for (target in workspace) page.button(target.name) { open(target) }
    }
}

package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.net.Uri
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

internal class SaveTransfer(private val activity: UiActivity) {
    private val create = activity.registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) writeBackup(uri)
    }
    private val open = activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) preview(R.string.save_import, R.string.save_read_failed) {
            NativeGame.parseBackup(readBackup(uri))
        }
    }

    fun export() {
        val timestamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss"))
        try {
            create.launch("SodiumPet-$timestamp.json")
        } catch (_: ActivityNotFoundException) {
            activity.toast(activity.s(R.string.save_picker_failed))
        }
    }

    fun pickBackup() {
        try {
            open.launch(arrayOf("application/json", "text/plain", "application/octet-stream"))
        } catch (_: ActivityNotFoundException) {
            activity.toast(activity.s(R.string.save_picker_failed))
        }
    }

    fun checkLegacy() = preview(R.string.save_check_legacy, R.string.save_check_failed) {
        NativeGame.findLegacy()
    }

    private fun writeBackup(uri: Uri) {
        transfer(R.string.save_export, R.string.save_export_failed, {
            val bytes = NativeGame.exportBackup()
            if (bytes.size > MAX_BYTES) throw OversizedBackup()
            val output = activity.contentResolver.openOutputStream(uri, "wt") ?: throw IOException()
            output.use { it.write(bytes) }
        }) {
            activity.toast(activity.s(R.string.save_exported))
        }
    }

    private fun readBackup(uri: Uri): ByteArray {
        val input = activity.contentResolver.openInputStream(uri) ?: throw IOException()
        return input.use {
            val bytes = ByteArrayOutputStream()
            val chunk = ByteArray(DEFAULT_BUFFER_SIZE)
            while (true) {
                val count = it.read(chunk)
                if (count == -1) break
                if (bytes.size() + count > MAX_BYTES) throw OversizedBackup()
                bytes.write(chunk, 0, count)
            }
            bytes.toByteArray()
        }
    }

    private fun preview(title: Int, failure: Int, read: () -> JSONObject?) {
        transfer(title, failure, {
            read()?.let { it to NativeGame.backupSummary(it) }
        }) { result ->
            if (result == null) {
                activity.toast(activity.s(R.string.save_no_legacy))
                return@transfer
            }
            val (backup, summary) = result
            AlertDialog.Builder(activity)
                .setTitle(title)
                .setMessage(activity.s(R.string.save_confirm_fmt, summary))
                .setNegativeButton(R.string.action_cancel, null)
                .setPositiveButton(R.string.save_import) { _, _ -> importBackup(backup) }
                .show()
        }
    }

    private fun importBackup(backup: JSONObject) {
        transfer(R.string.save_import, R.string.save_import_failed, { NativeGame.importBackup(backup) }) { count ->
            activity.refresh()
            val message = if (count == 0) activity.s(R.string.save_duplicate) else activity.s(R.string.save_imported_fmt, count)
            Toast.makeText(activity, message, Toast.LENGTH_LONG).show()
        }
    }

    private fun <T> transfer(title: Int, failure: Int, work: () -> T, done: (T) -> Unit) {
        val sheet = PetChoiceMenu.show(activity, activity.s(title), emptyList(), progress = true, cancelable = false)
        sheet.progress?.isIndeterminate = true
        activity.lifecycleScope.launch {
            val result = try {
                withContext(Dispatchers.IO) { work() }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                val message = if (error is OversizedBackup) R.string.save_too_large else failure
                Toast.makeText(activity, message, Toast.LENGTH_LONG).show()
                return@launch
            } finally {
                sheet.dismiss()
            }
            if (!activity.isFinishing && !activity.isDestroyed) done(result)
        }
    }

    private class OversizedBackup : IOException()
    private companion object {
        const val MAX_BYTES = 16 * 1024 * 1024
    }
}

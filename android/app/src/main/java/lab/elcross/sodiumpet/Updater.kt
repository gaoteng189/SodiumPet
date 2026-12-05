package lab.elcross.sodiumpet

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale

internal data class UpdateInfo(
    val versionName: String,
    val versionCode: Int,
    val notes: String,
    val mandatory: Boolean,
    val url: String,
    val mirror: String,
    val sha256: String,
    val size: Long,
)

/** 检查 / 下载 / 安装更新，只依赖 platform 的 HttpURLConnection。 */
internal object Updater {
    private const val PREF = "sodiumpet.updater"
    private const val CHANNEL_ID = "sodiumpet.updates"
    private const val NOTIFICATION_ID = 2001
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 30_000
    private const val MAX_REDIRECTS = 5
    private const val BUFFER = 64 * 1024
    private const val DIR = "update"
    const val AUTO_CHECK_INTERVAL_MS = PetTiming.HOUR_MS * 24

    fun server(context: Context): String = prefs(context).getString("server", null)
        ?.takeIf { it.isNotBlank() } ?: BuildConfig.UPDATE_SERVER

    fun setServer(context: Context, value: String) =
        prefs(context).edit().putString("server", value.trim().trimEnd('/')).apply()

    fun token(context: Context): String = prefs(context).getString("token", null)
        ?.takeIf { it.isNotBlank() } ?: BuildConfig.UPDATE_TOKEN

    fun setToken(context: Context, value: String) = prefs(context).edit().putString("token", value.trim()).apply()

    fun autoCheck(context: Context): Boolean = prefs(context).getBoolean("autoCheck", true)

    fun setAutoCheck(context: Context, value: Boolean) = prefs(context).edit().putBoolean("autoCheck", value).apply()

    fun lastCheck(context: Context): Long = prefs(context).getLong("lastCheck", 0L)

    private fun prefs(context: Context) = context.getSharedPreferences(PREF, Context.MODE_PRIVATE)

    fun currentVersion(): String = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"

    /** 在后台线程请求清单；没有新版本时返回 null，失败时带上错误文案。 */
    fun check(context: Context, onResult: (UpdateInfo?, String?) -> Unit) {
        val app = context.applicationContext
        val base = server(app)
        val token = token(app)
        Thread {
            val result = runCatching { fetch(app, base, token) }
            result.onSuccess { prefs(app).edit().putLong("lastCheck", System.currentTimeMillis()).apply() }
            post { result.fold({ onResult(it, null) }, { onResult(null, it.message ?: it.javaClass.simpleName) }) }
        }.start()
    }

    private fun fetch(context: Context, base: String, token: String): UpdateInfo? {
        val url = "$base/api/android/latest?channel=android&versionCode=${BuildConfig.VERSION_CODE}"
        val connection = open(url, token)
        try {
            val code = connection.responseCode
            val body = (if (code in 200..299) connection.inputStream else connection.errorStream)
                ?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401) error(context.getString(R.string.update_error_auth))
            if (code == 429) error(context.getString(R.string.update_error_blocked))
            if (code !in 200..299) error(context.getString(R.string.update_error_http_fmt, code))
            val root = JSONObject(body)
            val latest = root.optJSONObject("latest") ?: return null
            val versionCode = latest.optInt("versionCode")
            if (versionCode <= BuildConfig.VERSION_CODE) return null
            return UpdateInfo(
                versionName = latest.optString("versionName"),
                versionCode = versionCode,
                notes = latest.optString("notes"),
                mandatory = latest.optBoolean("mandatory"),
                url = latest.optString("url"),
                mirror = latest.optString("mirror"),
                sha256 = latest.optString("sha256").lowercase(Locale.ROOT),
                size = latest.optLong("size"),
            )
        } finally {
            connection.disconnect()
        }
    }

    private fun open(url: String, token: String): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "SodiumPet/${BuildConfig.VERSION_NAME}")
            setRequestProperty("Accept", "application/json")
            if (token.isNotEmpty()) setRequestProperty("X-Update-Token", token)
        }

    /**
     * 下载安装包：优先清单里的 123 直链，失败再回落到服务器镜像。
     * 传了 sha256 就一定校验，校验不过按失败处理。
     */
    fun download(context: Context, info: UpdateInfo, onProgress: (Int) -> Unit, onDone: (File) -> Unit, onError: (Exception) -> Unit) {
        val app = context.applicationContext
        Thread {
            val result = runCatching { transfer(app, info, onProgress) }
            post { result.fold(onDone) { onError(it as? Exception ?: RuntimeException(it)) } }
        }.start()
    }

    private fun transfer(context: Context, info: UpdateInfo, onProgress: (Int) -> Unit): File {
        val sources = listOfNotNull(info.url.takeIf { it.isNotBlank() }, info.mirror.takeIf { it.isNotBlank() && it != info.url }).distinct()
        require(sources.isNotEmpty()) { context.getString(R.string.update_error_no_source) }
        val dir = File(context.cacheDir, DIR).apply { mkdirs() }
        val target = File(dir, "SodiumPet-${info.versionName}.apk")
        var failure: Exception? = null
        for (source in sources) {
            try {
                val temp = File(dir, target.name + ".part")
                fetchToFile(source, temp, info.size, onProgress)
                val digest = sha256(temp)
                if (info.sha256.isNotEmpty() && digest != info.sha256) {
                    temp.delete()
                    error(context.getString(R.string.update_error_checksum))
                }
                if (!temp.renameTo(target)) {
                    temp.copyTo(target, overwrite = true)
                    temp.delete()
                }
                return target
            } catch (e: Exception) {
                failure = e
            }
        }
        throw failure ?: IllegalStateException(context.getString(R.string.update_error_download))
    }

    private fun fetchToFile(source: String, target: File, expected: Long, onProgress: (Int) -> Unit) {
        var url = source
        var redirects = 0
        while (true) {
            val connection = open(url, "").apply { instanceFollowRedirects = false }
            try {
                val code = connection.responseCode
                if (code in 300..399) {
                    val location = connection.getHeaderField("Location") ?: error("redirect without location")
                    require(++redirects <= MAX_REDIRECTS) { "too many redirects" }
                    url = URL(URL(url), location).toString()
                    continue
                }
                if (code !in 200..299) error("HTTP $code")
                val total = connection.contentLengthLong.takeIf { it > 0 } ?: expected
                var read = 0L
                var lastPercent = -1
                connection.inputStream.use { input ->
                    target.outputStream().use { output ->
                        val buffer = ByteArray(BUFFER)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            output.write(buffer, 0, count)
                            read += count
                            if (total > 0) {
                                val percent = (read * 100 / total).toInt().coerceIn(0, 100)
                                if (percent != lastPercent) {
                                    lastPercent = percent
                                    onProgress(percent)
                                }
                            }
                        }
                    }
                }
                onProgress(100)
                return
            } finally {
                connection.disconnect()
            }
        }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(BUFFER)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { String.format(Locale.ROOT, "%02x", it) }
    }

    fun canInstall(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.packageManager.canRequestPackageInstalls() else true

    fun requestInstallPermission(context: Context) {
        runCatching {
            context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    /** 拉起系统安装界面；没有「安装未知应用」权限时先把用户送到授权页。 */
    fun install(context: Context, apk: File): Boolean {
        if (!canInstall(context)) {
            requestInstallPermission(context)
            return false
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", apk)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching { context.startActivity(intent) }.isSuccess
    }

    /** 下载结束时界面已经不在前台，就用通知提示安装。 */
    fun notifyReady(context: Context, info: UpdateInfo, apk: File) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, context.getString(R.string.update_channel),
                NotificationManager.IMPORTANCE_DEFAULT))
        }
        val installIntent = PendingIntent.getActivity(context, NOTIFICATION_ID,
            Intent(context, MainActivity::class.java).putExtra(MainActivity.EXTRA_INSTALL_APK, apk.absolutePath),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(context.getString(R.string.update_notification_title_fmt, info.versionName))
            .setContentText(context.getString(R.string.update_notification_text))
            .setContentIntent(installIntent)
            .setAutoCancel(true)
            .build()
        runCatching { manager.notify(NOTIFICATION_ID, notification) }
    }

    fun sizeText(bytes: Long): String =
        if (bytes <= 0) "" else String.format(Locale.ROOT, "%.1f MB", bytes / 1048576.0)

    private val handler = Handler(Looper.getMainLooper())

    private fun post(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else handler.post(block)
    }
}

/** 检查更新 → 提示 → 下载 → 安装的完整交互，设置页和启动页共用。 */
internal class UpdateFlow(private val activity: Activity) {

    fun checkWithFeedback() {
        val notice = Toast.makeText(activity, activity.s(R.string.update_checking), Toast.LENGTH_SHORT).apply { show() }
        Updater.check(activity) { info, error ->
            notice.cancel()
            when {
                info != null -> prompt(info)
                error != null -> Toast.makeText(activity, activity.s(R.string.update_failed_fmt, error), Toast.LENGTH_LONG).show()
                else -> Toast.makeText(activity, activity.s(R.string.update_latest), Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun prompt(info: UpdateInfo) {
        if (activity.isFinishing || activity.isDestroyed) return
        val lines = buildList {
            add(activity.s(R.string.update_available_fmt, info.versionName))
            if (Updater.sizeText(info.size).isNotEmpty()) add(activity.s(R.string.update_size_fmt, Updater.sizeText(info.size)))
            if (info.notes.isNotBlank()) add(info.notes.trim())
        }
        AlertDialog.Builder(activity)
            .setTitle(activity.s(R.string.update_dialog_title))
            .setMessage(lines.joinToString("\n\n"))
            .setNegativeButton(if (info.mandatory) null else activity.s(R.string.update_later), null)
            .setPositiveButton(activity.s(R.string.update_download)) { _, _ -> download(info) }
            .setCancelable(!info.mandatory)
            .show()
    }

    private fun download(info: UpdateInfo) {
        val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        val label = TextView(activity).apply {
            text = activity.s(R.string.update_downloading_fmt, 0)
            setPadding(0, dp(12), 0, 0)
        }
        val body = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(16), dp(24), 0)
            addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            addView(label)
        }
        val dialog = AlertDialog.Builder(activity)
            .setTitle(activity.s(R.string.update_dialog_title))
            .setView(body)
            .setCancelable(false)
            .create()
        dialog.show()
        Updater.download(activity, info, onProgress = { percent ->
            bar.progress = percent
            if (!activity.isFinishing) label.text = activity.s(R.string.update_downloading_fmt, percent)
        }, onDone = { apk ->
            if (!activity.isFinishing) dialog.dismiss()
            if (!Updater.install(activity, apk)) Updater.notifyReady(activity, info, apk)
        }, onError = { error ->
            if (!activity.isFinishing) dialog.dismiss()
            Toast.makeText(activity, activity.s(R.string.update_failed_fmt, error.message ?: ""), Toast.LENGTH_LONG).show()
        })
    }

    private fun dp(value: Int) = (value * activity.resources.displayMetrics.density).toInt()
}

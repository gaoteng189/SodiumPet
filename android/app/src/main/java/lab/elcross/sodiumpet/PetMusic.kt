package lab.elcross.sodiumpet

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import androidx.annotation.StringRes
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.random.Random

/**
 * 应用级音乐播放器：播放 [NativeGame.home]/files 里导入的音频，
 * 自动读取同名 .lrc，并对外提供状态/进度回调给音乐页与歌词浮窗。
 */
object PetMusic {
    private const val KEY = "music"
    private const val CHANNEL_ID = "music"
    private const val NOTIFICATION_ID = 1002
    private const val TICK_MS = 400L
    const val ACTION_PREV = "lab.elcross.sodiumpet.music.PREV"
    const val ACTION_TOGGLE = "lab.elcross.sodiumpet.music.TOGGLE"
    const val ACTION_NEXT = "lab.elcross.sodiumpet.music.NEXT"
    const val ACTION_STOP = "lab.elcross.sodiumpet.music.STOP"

    private val audioExtensions = setOf("mp3", "m4a", "aac", "wav", "ogg", "flac", "opus", "wma")

    private var context: Context? = null
    private val handler = Handler(Looper.getMainLooper())

    /** 通知与错误提示用的文案；没有 Context 时退化为空串 */
    private fun s(@StringRes id: Int, vararg args: Any): String =
        context?.getString(id, *args).orEmpty()
    private var player: MediaPlayer? = null
    private var current: File? = null
    private var preparing = false
    private var autoPlay = false
    private var focusHeld = false
    private var focusRequest: AudioFocusRequest? = null
    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            handler.post { pause() }
        }
    }
    private var error: String? = null
    private val listeners = linkedSetOf<() -> Unit>()
    private val lyricCache = mutableMapOf<String, Pair<Long, List<LyricLine>>>()

    var loop = false
        private set
    var shuffle = false
        private set
    var volume = 0.8f
        private set

    private var favorites = linkedSetOf<String>()

    /** 歌单或列表变化时自增，页面用它决定要不要重建 */
    var revision = 0
        private set

    data class LyricLine(val at: Int, val text: String)

    private val readyPlayer: MediaPlayer? get() = if (preparing) null else player
    val isPlaying: Boolean get() = runCatching { readyPlayer?.isPlaying == true }.getOrDefault(false)
    val isLoaded: Boolean get() = current != null
    val currentFile: File? get() = current
    val errorMessage: String? get() = error
    val position: Int get() = runCatching { readyPlayer?.currentPosition ?: 0 }.getOrDefault(0)
    val duration: Int get() = runCatching { readyPlayer?.duration ?: 0 }.getOrDefault(0)
    val title: String get() = current?.nameWithoutExtension.orEmpty()

    private val ticker = object : Runnable {
        override fun run() {
            if (current == null || !isPlaying) return
            notifyListeners()
            handler.postDelayed(this, TICK_MS)
        }
    }

    fun init(ctx: Context) {
        if (context != null) return
        context = ctx.applicationContext
        loadState()
    }

    fun addListener(listener: () -> Unit) { listeners.add(listener) }
    fun removeListener(listener: () -> Unit) { listeners.remove(listener) }

    private fun notifyListeners() {
        for (listener in listeners.toList()) runCatching { listener() }
    }

    // ------------------------------------------------------------ 播放列表

    /** 音乐库根目录；子文件夹也算同一库的不同分组 */
    private fun libraryRoot(): File = File(NativeGame.home, "files")

    fun tracks(): List<File> {
        val root = libraryRoot()
        return root.walkTopDown()
            .onEnter { !it.name.startsWith(".") }
            .filter { it.isFile && it.extension.lowercase() in audioExtensions }
            .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { relativePath(it) })
            .toList()
    }

    /** 相对音乐库根目录的路径，用来区分不同文件夹里的同名歌曲 */
    fun relativePath(file: File): String =
        file.relativeToOrNull(libraryRoot())?.invariantSeparatorsPath ?: file.name

    /** 歌曲所在子文件夹，根目录返回空串 */
    fun folderOf(file: File): String = relativePath(file).substringBeforeLast('/', "")

    fun favorites(): List<File> = tracks().filter { isFavorite(it) }

    fun isFavorite(file: File): Boolean = relativePath(file) in favorites

    fun toggleFavorite(file: File) {
        val key = relativePath(file)
        if (!favorites.remove(key)) favorites.add(key)
        revision++
        saveState()
        notifyListeners()
    }

    // ------------------------------------------------------------ 控制

    fun play(file: File, autoplay: Boolean = true) {
        if (!file.isFile) {
            error = s(R.string.music_error_missing)
            notifyListeners()
            return
        }
        stopInternal(cancelNotification = false)
        error = null
        current = file
        autoPlay = autoplay
        preparing = true
        val next = MediaPlayer()
        player = next
        try {
            next.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            next.setDataSource(file.path)
            next.setOnPreparedListener { media ->
                if (media !== player) return@setOnPreparedListener
                preparing = false
                media.setVolume(volume, volume)
                media.isLooping = loop
                if (autoPlay) start(media) else {
                    updateNotification()
                    notifyListeners()
                }
            }
            next.setOnCompletionListener {
                if (it === player && !loop) playRelative(1)
            }
            next.setOnErrorListener { media, what, extra ->
                if (media !== player) return@setOnErrorListener true
                player = null
                media.release()
                abandonFocus()
                preparing = false
                error = s(R.string.music_error_decode_fmt, what, extra)
                notifyListeners()
                updateNotification()
                true
            }
            next.prepareAsync()
            notifyListeners()
        } catch (err: Exception) {
            preparing = false
            error = s(R.string.music_error_play_fmt, err.message ?: err.javaClass.simpleName)
            player = null
            next.release()
            notifyListeners()
        }
    }

    fun toggle() {
        val media = player ?: return
        if (preparing) {
            autoPlay = !autoPlay
            notifyListeners()
            return
        }
        runCatching {
            if (media.isPlaying) {
                media.pause()
                abandonFocus()
            } else {
                start(media)
            }
        }
        updateNotification()
        notifyListeners()
    }

    fun pause() {
        val media = player ?: return
        if (preparing) { autoPlay = false; return }
        runCatching { if (media.isPlaying) media.pause() }
        abandonFocus()
        updateNotification()
        notifyListeners()
    }

    fun next() = playRelative(1)
    fun previous() = playRelative(-1)

    private fun playRelative(step: Int) {
        val list = tracks()
        if (list.isEmpty()) return
        val index = list.indexOfFirst { it.name == current?.name }
        val target = if (shuffle && list.size > 1) {
            var pick = index
            while (pick == index) pick = Random.nextInt(list.size)
            list[pick]
        } else {
            val base = if (index < 0) 0 else index + step
            list[((base % list.size) + list.size) % list.size]
        }
        play(target)
    }

    fun seekTo(ms: Int) {
        val media = player ?: return
        if (preparing) return
        runCatching { media.seekTo(ms.coerceIn(0, duration)) }
        notifyListeners()
    }

    fun setVolume(value: Float, persist: Boolean = true) {
        volume = value.coerceIn(0f, 1f)
        readyPlayer?.setVolume(volume, volume)
        if (persist) saveState()
        notifyListeners()
    }

    fun setLoop(enabled: Boolean) {
        loop = enabled
        readyPlayer?.isLooping = enabled
        saveState()
        updateNotification()
        notifyListeners()
    }

    fun setShuffle(enabled: Boolean) {
        shuffle = enabled
        saveState()
        notifyListeners()
    }

    fun stop() = stopInternal(cancelNotification = true)

    fun release() {
        stopInternal(cancelNotification = true)
        handler.removeCallbacksAndMessages(null)
        context?.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
        context = null
    }

    private fun start(media: MediaPlayer) {
        if (!requestFocus()) {
            error = s(R.string.music_error_focus)
            notifyListeners()
            return
        }
        media.start()
        autoPlay = true
        error = null
        handler.removeCallbacks(ticker)
        handler.post(ticker)
        updateNotification()
    }

    private fun stopInternal(cancelNotification: Boolean) {
        handler.removeCallbacks(ticker)
        runCatching { player?.release() }
        player = null
        current = null
        preparing = false
        autoPlay = false
        abandonFocus()
        if (cancelNotification) context?.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
        notifyListeners()
    }

    // ------------------------------------------------------------ 歌词

    fun lyricAt(ms: Int): String? {
        val file = current ?: return null
        val lines = lyricLines(file)
        if (lines.isEmpty()) return null
        var found: String? = null
        for (line in lines) {
            if (line.at <= ms + 150) found = line.text else break
        }
        return found
    }

    fun lyricLines(file: File): List<LyricLine> {
        val lrc = sidecar(file) ?: return emptyList()
        val cached = lyricCache[lrc.path]
        val stamp = lrc.lastModified()
        if (cached != null && cached.first == stamp) return cached.second
        val parsed = parseLrc(runCatching { lrc.readText() }.getOrDefault(""))
        lyricCache[lrc.path] = stamp to parsed
        return parsed
    }

    private fun sidecar(file: File): File? {
        val base = file.nameWithoutExtension
        fun find(dir: File?): File? = dir?.listFiles()?.firstOrNull {
            it.isFile && it.extension.equals("lrc", true) && it.nameWithoutExtension.equals(base, true)
        }
        // 先看歌曲所在文件夹，再看音乐库根目录
        return find(file.parentFile) ?: find(libraryRoot())
    }

    private fun parseLrc(raw: String): List<LyricLine> {
        val result = mutableListOf<LyricLine>()
        var offset = 0
        val tag = Regex("\\[(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,3}))?]")
        for (line in raw.split(Regex("\\r?\\n"))) {
            val offsetTag = Regex("\\[offset:\\s*([+-]?\\d+)]").find(line)
            if (offsetTag != null) {
                offset = offsetTag.groupValues[1].toIntOrNull() ?: 0
                continue
            }
            val text = line.replace(tag, "").trim()
            if (text.isEmpty()) continue
            for (match in tag.findAll(line)) {
                val minute = match.groupValues[1].toIntOrNull() ?: continue
                val second = match.groupValues[2].toIntOrNull() ?: continue
                val fraction = match.groupValues[3].let { raw ->
                    if (raw.isEmpty()) 0 else raw.padEnd(3, '0').take(3).toInt()
                }
                result.add(LyricLine(minute * 60_000 + second * 1000 + fraction + offset, text))
            }
        }
        return result.sortedBy { it.at }
    }

    /** 歌词浮窗显示的一行文字 */
    fun displayLine(): String {
        val file = current ?: return s(R.string.music_local)
        val line = lyricAt(position)
        if (!line.isNullOrBlank()) return line
        return if (isPlaying) s(R.string.music_line_playing_fmt, title) else s(R.string.music_line_paused_fmt, title)
    }

    // ------------------------------------------------------------ 偏好存档

    private fun loadState() {
        val saved = NativeGame.read(NativeGame.profileKey(KEY)) as? JSONObject
        loop = saved?.optBoolean("loop") ?: false
        shuffle = saved?.optBoolean("shuffle") ?: false
        volume = (saved?.optDouble("volume") ?: 0.8).toFloat().coerceIn(0f, 1f)
        favorites = linkedSetOf()
        saved?.optJSONArray("favorites")?.let { array ->
            for (i in 0 until array.length()) array.optString(i).takeIf { it.isNotBlank() }?.let { favorites.add(it) }
        }
    }

    private fun saveState() {
        if (!NativeGame.isReady()) return
        val payload = JSONObject()
            .put("loop", loop)
            .put("shuffle", shuffle)
            .put("volume", volume.toDouble())
            .put("favorites", JSONArray(favorites.toList()))
        NativeGame.write(NativeGame.profileKey(KEY), payload)
    }

    // ------------------------------------------------------------ 音频焦点

    private fun requestFocus(): Boolean {
        val manager = context?.getSystemService(AudioManager::class.java) ?: return true
        val request = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            .setOnAudioFocusChangeListener(focusListener)
            .build()
            .also { focusRequest = it }
        focusHeld = manager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        return focusHeld
    }

    private fun abandonFocus() {
        if (!focusHeld) return
        focusHeld = false
        val manager = context?.getSystemService(AudioManager::class.java) ?: return
        val request = focusRequest
        if (request != null) manager.abandonAudioFocusRequest(request)
        else @Suppress("DEPRECATION") manager.abandonAudioFocus(focusListener)
    }

    // ------------------------------------------------------------ 通知

    fun handleAction(action: String?) {
        when (action) {
            ACTION_PREV -> previous()
            ACTION_TOGGLE -> toggle()
            ACTION_NEXT -> next()
            ACTION_STOP -> stop()
        }
    }

    private fun updateNotification() {
        val ctx = context ?: return
        val manager = ctx.getSystemService(NotificationManager::class.java) ?: return
        if (current == null) {
            manager.cancel(NOTIFICATION_ID)
            return
        }
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, s(R.string.music_channel), NotificationManager.IMPORTANCE_LOW)
        )
        fun action(id: Int, action: String, icon: Int, label: String): Notification.Action =
            Notification.Action.Builder(icon, label, PendingIntent.getBroadcast(
                ctx, id, Intent(ctx, PetMusicReceiver::class.java).setAction(action),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )).build()
        val open = PendingIntent.getActivity(
            ctx, 200,
            Intent(ctx, UiActivity::class.java).putExtra("view", "music").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val builder = Notification.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title.ifEmpty { s(R.string.music_local) })
            .setContentText(if (isPlaying) s(R.string.music_now_playing) else s(R.string.music_paused))
            .setContentIntent(open)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .addAction(action(101, ACTION_PREV, android.R.drawable.ic_media_previous, s(R.string.music_previous)))
            .addAction(
                if (isPlaying) action(102, ACTION_TOGGLE, android.R.drawable.ic_media_pause, s(R.string.music_pause))
                else action(102, ACTION_TOGGLE, android.R.drawable.ic_media_play, s(R.string.music_play))
            )
            .addAction(action(103, ACTION_NEXT, android.R.drawable.ic_media_next, s(R.string.music_next)))
        builder.setStyle(Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2))
        runCatching { manager.notify(NOTIFICATION_ID, builder.build()) }
    }
}

class PetMusicReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        PetMusic.init(context)
        PetMusic.handleAction(intent.action)
    }
}

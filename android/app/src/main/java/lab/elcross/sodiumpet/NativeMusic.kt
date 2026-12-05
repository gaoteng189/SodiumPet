package lab.elcross.sodiumpet

import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import java.io.File
import java.util.Locale

/** 本地音乐页：播放控制、我的歌单、导入音频与歌词。 */
class NativeMusic(private val activity: UiActivity) {
    private lateinit var page: NativePage
    private var onlyFavorites = false
    private var titleView: TextView? = null
    private var timeView: TextView? = null
    private var seek: SeekBar? = null
    private var playButton: Button? = null
    private var dragging = false
    private var builtTrack: String? = null
    private var builtList = ""

    private val listener: () -> Unit = { if (::page.isInitialized) sync() }

    fun show(page: NativePage, @Suppress("UNUSED_PARAMETER") argument: String = "") {
        this.page = page
        PetMusic.init(activity)
        PetMusic.addListener(listener)
        build()
    }

    fun close() {
        PetMusic.removeListener(listener)
    }

    private fun build() {
        val body = page.body
        body.removeAllViews()
        titleView = null
        timeView = null
        seek = null
        playButton = null

        page.section(activity.s(R.string.music_now_playing))
        val card = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(page.dp(16), page.dp(14), page.dp(16), page.dp(14))
            background = GradientDrawable().apply {
                cornerRadius = page.dp(16).toFloat()
                setColor(page.colors.surface2)
            }
        }
        body.addView(card, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(10) })
        titleView = TextView(activity).apply {
            textSize = 18f
            setTextColor(page.colors.onSurface)
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        card.addView(titleView)
        timeView = TextView(activity).apply {
            textSize = 12f
            setTextColor(page.colors.onVariant)
            setPadding(0, page.dp(4), 0, 0)
        }
        card.addView(timeView)
        seek = SeekBar(activity).apply {
            max = 1000
            progressTintList = ColorStateList.valueOf(page.colors.accent)
            thumbTintList = ColorStateList.valueOf(page.colors.accent)
            contentDescription = activity.s(R.string.music_progress)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                    if (!fromUser) return
                    val total = PetMusic.duration
                    if (total > 0) timeView?.text = format(progress * total / 1000) + " / " + format(total)
                }

                override fun onStartTrackingTouch(bar: SeekBar) { dragging = true }
                override fun onStopTrackingTouch(bar: SeekBar) {
                    dragging = false
                    val total = PetMusic.duration
                    if (total > 0) PetMusic.seekTo(bar.progress * total / 1000)
                }
            })
        }
        card.addView(seek)
        val controls = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        card.addView(controls, LinearLayout.LayoutParams(-1, -2))
        controls.addView(small(activity.s(R.string.music_previous)) { PetMusic.previous() }, LinearLayout.LayoutParams(0, -2, 1f))
        playButton = small(activity.s(R.string.music_play)) { PetMusic.toggle() }
        controls.addView(playButton, LinearLayout.LayoutParams(0, -2, 1f).apply {
            marginStart = page.dp(6)
            marginEnd = page.dp(6)
        })
        controls.addView(small(activity.s(R.string.music_next)) { PetMusic.next() }, LinearLayout.LayoutParams(0, -2, 1f))
        val modes = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        card.addView(modes, LinearLayout.LayoutParams(-1, -2).apply { topMargin = page.dp(6) })
        modes.addView(modeButton({ activity.s(R.string.music_loop_fmt, activity.s(if (PetMusic.loop) R.string.state_on else R.string.state_off)) })
            { PetMusic.setLoop(!PetMusic.loop) }, LinearLayout.LayoutParams(0, -2, 1f))
        modes.addView(modeButton({ activity.s(R.string.music_shuffle_fmt, activity.s(if (PetMusic.shuffle) R.string.state_on else R.string.state_off)) })
            { PetMusic.setShuffle(!PetMusic.shuffle) }, LinearLayout.LayoutParams(0, -2, 1f).apply {
            marginStart = page.dp(6)
        })
        val volume = SeekBar(activity).apply {
            max = 100
            progress = (PetMusic.volume * 100).toInt()
            progressTintList = ColorStateList.valueOf(page.colors.accent)
            thumbTintList = ColorStateList.valueOf(page.colors.accent)
            contentDescription = activity.s(R.string.music_volume)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                    if (fromUser) PetMusic.setVolume(progress / 100f, persist = false)
                }

                override fun onStartTrackingTouch(bar: SeekBar) {}
                override fun onStopTrackingTouch(bar: SeekBar) {
                    PetMusic.setVolume(bar.progress / 100f)
                }
            })
        }
        card.addView(volume)
        val lyricOn = NativeGame.config.optBoolean("lyricEnabled", false)
        page.button(activity.s(R.string.music_lyric_fmt, activity.s(if (lyricOn) R.string.state_opened else R.string.state_closed))) {
            val service = PetRuntime.service
            if (service == null) activity.toast(activity.s(R.string.hint_start_pet_first)) else service.toggleLyric()
            activity.refresh()
        }
        page.button(activity.s(R.string.music_lyric_style)) { activity.navigate("editor", "lyric") }

        val tracks = PetMusic.tracks()
        val favorites = PetMusic.favorites()
        page.section(if (onlyFavorites) activity.s(R.string.music_my_playlist_fmt, favorites.size) else activity.s(R.string.music_all_tracks_fmt, tracks.size))
        if (tracks.isNotEmpty()) page.button(if (onlyFavorites) activity.s(R.string.music_show_all) else activity.s(R.string.music_only_favorites)) {
            onlyFavorites = !onlyFavorites
            activity.refresh()
        }
        val shown = if (onlyFavorites) favorites else tracks
        if (tracks.isEmpty()) {
            page.text(activity.s(R.string.music_empty))
        } else if (shown.isEmpty()) {
            page.text(activity.s(R.string.music_playlist_empty))
        }
        for (track in shown) {
            val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
            page.body.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(6) })
            val playing = PetMusic.currentFile?.name == track.name
            val label = (if (playing) "▶ " else "") + track.nameWithoutExtension
            row.addView(small(label) { PetMusic.play(track) }, LinearLayout.LayoutParams(0, -2, 1f))
            row.addView(small(if (PetMusic.isFavorite(track)) "★" else "☆") {
                PetMusic.toggleFavorite(track)
                activity.refresh()
            }, LinearLayout.LayoutParams(page.dp(56), -2).apply { marginStart = page.dp(6) })
        }
        page.section(activity.s(R.string.music_import_section))
        page.button(activity.s(R.string.music_import_audio)) { activity.pick("audio") }
        page.button(activity.s(R.string.music_import_lyric)) { activity.pick("lrc") }
        page.text(activity.s(R.string.music_import_hint))
        PetMusic.errorMessage?.let { page.text(activity.s(R.string.music_player_hint_fmt, it)) }
        builtTrack = PetMusic.currentFile?.name
        builtList = signature()
        sync()
    }

    private fun sync() {
        if (!::page.isInitialized) return
        if (signature() != builtList || PetMusic.currentFile?.name != builtTrack) {
            build()
            return
        }
        val file = PetMusic.currentFile
        titleView?.text = file?.nameWithoutExtension ?: activity.s(R.string.music_nothing_playing)
        val total = PetMusic.duration
        val position = PetMusic.position
        if (!dragging) {
            seek?.progress = if (total > 0) (position * 1000 / total).coerceIn(0, 1000) else 0
            timeView?.text = format(position) + " / " + format(total)
        }
        playButton?.text = activity.s(if (PetMusic.isPlaying) R.string.music_pause else R.string.music_play)
    }

    private fun signature(): String =
        PetMusic.revision.toString() + "#" + (PetMusic.currentFile?.name ?: "") + "#" + onlyFavorites + "#" + PetMusic.tracks().size

    private fun format(ms: Int): String {
        val seconds = (ms.coerceAtLeast(0)) / 1000
        return String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60)
    }

    private fun small(label: String, onClick: () -> Unit): Button = Button(activity).apply {
        text = label
        isAllCaps = false
        textSize = 14f
        gravity = Gravity.CENTER
        minHeight = page.dp(42)
        setPadding(page.dp(8), 0, page.dp(8), 0)
        setTextColor(page.colors.onSurface)
        background = RippleDrawable(
            ColorStateList.valueOf(0x24FFFFFF),
            GradientDrawable().apply { setColor(page.colors.surface); cornerRadius = page.dp(12).toFloat() },
            null
        )
        setOnClickListener { onClick() }
    }

    private fun modeButton(label: () -> String, onClick: () -> Unit): Button {
        val button = small(label(), onClick)
        button.setOnClickListener {
            onClick()
            button.text = label()
        }
        return button
    }
}

package lab.elcross.sodiumpet

import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt

/** 本地音乐页：播放控制、我的歌单、导入音频与歌词。 */
class NativeMusic(private val activity: UiActivity) {
    private lateinit var page: NativePage
    private var onlyFavorites = false
    private var tracks = emptyList<File>()
    private val trackButtons = mutableMapOf<File, Button>()
    private var titleView: TextView? = null
    private var timeView: TextView? = null
    private var errorView: TextView? = null
    private var seek: SeekBar? = null
    private var playButton: Button? = null
    private var dragging = false
    private var builtRevision = 0
    private var selected: File? = null

    private val listener: () -> Unit = {
        if (PetMusic.revision == builtRevision) sync() else build()
    }

    fun show(page: NativePage, @Suppress("UNUSED_PARAMETER") argument: String = "") {
        this.page = page
        PetMusic.init(activity)
        tracks = PetMusic.tracks()
        PetMusic.addListener(listener)
        build()
    }

    fun close() {
        PetMusic.removeListener(listener)
    }

    private fun build() {
        page.body.removeAllViews()
        titleView = null
        timeView = null
        errorView = null
        seek = null
        playButton = null
        dragging = false
        selected = null
        trackButtons.clear()
        builtRevision = PetMusic.revision

        if (tracks.isNotEmpty() || PetMusic.isLoaded) {
            player()
        } else {
            page.section(activity.s(R.string.music_empty_title))
            page.text(activity.s(R.string.music_empty_hint))
        }
        page.button(activity.s(R.string.music_import_folder)) { activity.pick("folder") }
        page.button(activity.s(R.string.music_import_audio)) { activity.pick("audio") }
        page.button(activity.s(R.string.music_import_lyric)) { activity.pick("lrc") }
        page.text(activity.s(R.string.music_lyric_hint))

        lateinit var lyricButton: Button
        lyricButton = page.button(lyricLabel()) {
            val service = PetRuntime.service
            if (service == null) activity.toast(activity.s(R.string.hint_start_pet_first)) else service.toggleLyric()
            lyricButton.text = lyricLabel()
        }
        page.button(activity.s(R.string.settings_lyric_style)) { activity.navigate("editor", "lyric") }

        if (tracks.isNotEmpty()) {
            val shown = if (onlyFavorites) tracks.filter(PetMusic::isFavorite) else tracks
            page.section(
                if (onlyFavorites) activity.s(R.string.music_my_playlist_fmt, shown.size)
                else activity.s(R.string.music_all_tracks_fmt, shown.size)
            )
            page.button(if (onlyFavorites) activity.s(R.string.music_show_all) else activity.s(R.string.music_only_favorites)) {
                onlyFavorites = !onlyFavorites
                build()
            }
            if (shown.isEmpty()) page.text(activity.s(R.string.music_playlist_empty))
            for ((folder, list) in shown.groupBy { PetMusic.folderOf(it) }) {
                if (folder.isNotEmpty()) page.section(folder)
                for (track in list) addTrack(track)
            }
        }
        sync()
    }

    private fun lyricLabel() = activity.s(
        R.string.music_lyric_fmt,
        activity.s(if (NativeGame.config.optBoolean("lyricEnabled", false)) R.string.state_opened else R.string.state_closed)
    )

    private fun player() {
        page.section(activity.s(R.string.music_player))
        val card = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(page.dp(16), page.dp(14), page.dp(16), page.dp(12))
            background = GradientDrawable().apply {
                cornerRadius = page.dp(16).toFloat()
                setColor(page.colors.surface2)
            }
        }
        page.body.addView(card, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(10) })
        titleView = TextView(activity).apply {
            textSize = 18f
            setTextColor(page.colors.onSurface)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        }
        card.addView(titleView)
        errorView = TextView(activity).apply {
            textSize = 14f
            setTextColor(page.colors.onSurface)
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }
        card.addView(errorView)
        timeView = TextView(activity).apply {
            textSize = 13f
            setTextColor(page.colors.onVariant)
            setPadding(0, page.dp(4), 0, 0)
        }
        card.addView(timeView)
        seek = slider(activity.s(R.string.music_progress)).apply {
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                    if (!fromUser) return
                    timeView?.text = format(progress) + " / " + format(bar.max)
                    if (!dragging) PetMusic.seekTo(progress)
                }

                override fun onStartTrackingTouch(bar: SeekBar) { dragging = true }
                override fun onStopTrackingTouch(bar: SeekBar) {
                    dragging = false
                    PetMusic.seekTo(bar.progress)
                }
            })
        }
        card.addView(seek, LinearLayout.LayoutParams(-1, page.dp(48)))

        val controls = LinearLayout(activity)
        card.addView(controls)
        controls.addView(small(activity.s(R.string.music_previous)) { PetMusic.previous() }, LinearLayout.LayoutParams(0, -2, 1f))
        playButton = small(activity.s(R.string.music_play), primary = true) {
            val current = PetMusic.currentFile
            if (current == null) tracks.firstOrNull()?.let { PetMusic.play(it) }
            else if (PetMusic.errorMessage != null) PetMusic.play(current)
            else PetMusic.toggle()
        }
        controls.addView(playButton, LinearLayout.LayoutParams(0, -2, 1f).apply {
            marginStart = page.dp(6)
            marginEnd = page.dp(6)
        })
        controls.addView(small(activity.s(R.string.music_next)) { PetMusic.next() }, LinearLayout.LayoutParams(0, -2, 1f))
        val modes = LinearLayout(activity)
        card.addView(modes, LinearLayout.LayoutParams(-1, -2).apply { topMargin = page.dp(6) })
        modes.addView(modeButton(activity.s(R.string.music_loop), PetMusic.loop, PetMusic::setLoop),
            LinearLayout.LayoutParams(0, -2, 1f))
        modes.addView(modeButton(activity.s(R.string.music_shuffle), PetMusic.shuffle, PetMusic::setShuffle),
            LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = page.dp(6) })

        val volumeLabel = TextView(activity).apply {
            textSize = 13f
            setTextColor(page.colors.onVariant)
            setPadding(0, page.dp(8), 0, 0)
        }
        card.addView(volumeLabel)
        val volume = slider(activity.s(R.string.music_volume)).apply {
            max = 100
            progress = (PetMusic.volume * 100).roundToInt()
            volumeLabel.text = activity.s(R.string.music_volume_fmt, progress)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                private var tracking = false
                override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                    if (fromUser) {
                        volumeLabel.text = activity.s(R.string.music_volume_fmt, progress)
                        PetMusic.setVolume(progress / 100f, persist = !tracking)
                    }
                }

                override fun onStartTrackingTouch(bar: SeekBar) { tracking = true }
                override fun onStopTrackingTouch(bar: SeekBar) {
                    tracking = false
                    PetMusic.setVolume(bar.progress / 100f)
                }
            })
        }
        card.addView(volume, LinearLayout.LayoutParams(-1, page.dp(48)))
    }

    private fun addTrack(track: File) {
        val row = LinearLayout(activity)
        page.body.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(6) })
        val song = small(track.nameWithoutExtension) { PetMusic.play(track) }.apply {
            gravity = Gravity.START or Gravity.CENTER_VERTICAL
            setPadding(page.dp(12), page.dp(6), page.dp(12), page.dp(6))
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        }
        trackButtons[track] = song
        row.addView(song, LinearLayout.LayoutParams(0, -2, 1f))
        val favorite = PetMusic.isFavorite(track)
        val star = small(if (favorite) "★" else "☆") { PetMusic.toggleFavorite(track) }.apply {
            contentDescription = activity.s(
                R.string.lib_favorite_desc_fmt,
                activity.s(if (favorite) R.string.lib_unfavorite else R.string.lib_favorite),
                track.nameWithoutExtension
            )
        }
        row.addView(star, LinearLayout.LayoutParams(page.dp(48), -2).apply { marginStart = page.dp(6) })
    }

    private fun sync() {
        val file = PetMusic.currentFile
        if (selected != file) {
            selected?.let { trackButtons[it]?.text = it.nameWithoutExtension }
            file?.let { trackButtons[it]?.text = activity.s(R.string.music_current_track_fmt, it.nameWithoutExtension) }
            selected = file
        }
        titleView?.text = file?.nameWithoutExtension ?: activity.s(R.string.music_no_selection)
        val total = PetMusic.duration.coerceAtLeast(0)
        val position = PetMusic.position
        if (!dragging) {
            seek?.apply {
                isEnabled = total > 0
                max = total
                progress = position
            }
            timeView?.text = format(position) + " / " + format(total)
        }
        val error = PetMusic.errorMessage
        errorView?.apply {
            if (text.toString() != error.orEmpty()) text = error
            visibility = if (error.isNullOrBlank()) View.GONE else View.VISIBLE
        }
        playButton?.text = when {
            error != null -> activity.s(R.string.action_retry)
            PetMusic.isPlaying -> activity.s(R.string.music_pause)
            else -> activity.s(R.string.music_play)
        }
    }

    private fun format(ms: Int): String {
        val seconds = ms.coerceAtLeast(0) / 1000
        return String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60)
    }

    private fun slider(label: String) = SeekBar(activity).apply {
        progressTintList = ColorStateList.valueOf(page.colors.accent)
        thumbTintList = ColorStateList.valueOf(page.colors.accent)
        contentDescription = label
    }

    private fun small(label: String, primary: Boolean = false, onClick: () -> Unit): Button = Button(activity).apply {
        text = label
        isAllCaps = false
        textSize = 14f
        gravity = Gravity.CENTER
        minHeight = page.dp(48)
        setPadding(page.dp(8), page.dp(4), page.dp(8), page.dp(4))
        val foreground = if (primary) page.colors.onAccent else page.colors.onSurface
        setTextColor(foreground)
        background = RippleDrawable(
            ColorStateList.valueOf(foreground and 0x00ffffff or 0x24000000),
            GradientDrawable().apply {
                setColor(if (primary) page.colors.accent else page.colors.surface)
                cornerRadius = page.dp(12).toFloat()
            }, null
        )
        setOnClickListener { onClick() }
    }

    private fun modeButton(label: String, checked: Boolean, change: (Boolean) -> Unit) =
        CheckBox(activity).apply {
            text = label
            textSize = 14f
            setTextColor(page.colors.onSurface)
            minHeight = page.dp(48)
            isChecked = checked
            buttonTintList = ColorStateList(
                arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
                intArrayOf(page.colors.onSurface, page.colors.onVariant)
            )
            setOnCheckedChangeListener { _, value -> change(value) }
        }
}

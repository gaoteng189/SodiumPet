package lab.elcross.sodiumpet

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.security.MessageDigest
import java.util.UUID

internal const val NS = "sodiumpet.android.v1"
private const val PROFILES = "$NS.profiles"
private const val ACTIVE = "$NS.active"
private const val SAVE = "$NS.save."
private const val CONFIG = "$NS.config."
private const val FORMAT = "SodiumPet"
private const val VERSION = 1

/** Private records stay in the native store. Only the portable projection leaves the device. */
internal class SaveArchive(private val context: Context, private val defaults: JSONObject) {
    private val primary = File(context.filesDir, "native-game.json")
    private val snapshot = File(context.filesDir, "game-backup.json")
    private val previous = File(context.noBackupFilesDir, "before-update.json")
    private val configKeys = defaults.getJSONObject("config").keys().asSequence().toSet() +
        setOf("favItems", "lyricEnabled")
    private val saveKeys = defaults.getJSONObject("save").keys().asSequence().toSet() +
        setOf("countersFixed", "presets")
    var notice: String? = null
        private set

    private fun readJson(text: String): JSONObject {
        val parser = JSONTokener(text.removePrefix("\uFEFF"))
        val json = parser.nextValue() as JSONObject
        require(parser.nextClean() == '\u0000')
        return json
    }

    private fun validateSave(save: JSONObject) {
        if (save.has("version")) require(save.getInt("version") in 1..defaults.getJSONObject("save").getInt("version"))
        require(save.opt("exp") is Number && save.getLong("exp") >= 0)
        val stats = save.getJSONObject("stats")
        require(stats.length() > 0 && stats.keys().asSequence().all { stats.opt(it) is Number })
        for (key in listOf("inventory", "achievements", "counters", "cooldowns")) {
            if (save.has(key)) save.getJSONObject(key)
        }
        if (save.has("log")) save.getJSONArray("log")
        if (!save.isNull("job")) {
            val job = save.getJSONObject("job")
            require(job.opt("name") is String)
            for (key in listOf("endAt", "exp", "coin", "satiety", "electron")) require(job.opt(key) is Number)
        }
    }

    /** Rebuild missing catalogue entries from the actual save keys before choosing the active profile. */
    private fun normalize(data: JSONObject, fallback: (() -> JSONObject?)? = null): JSONObject {
        val records = linkedMapOf<String, JSONObject>()
        for (entry in data.optJSONArray(PROFILES)?.rows().orEmpty()) {
            val id = entry.optString("id")
            if (id.isNotBlank()) records.putIfAbsent(id, entry)
        }
        val ids = data.keys().asSequence().filter { it.startsWith(SAVE) }.map { it.removePrefix(SAVE) }.toList()
        val valid = mutableListOf<String>()
        val backup by lazy { fallback?.invoke() }
        for (id in ids) {
            val save = try {
                require(id.isNotBlank())
                val value = data.get(SAVE + id)
                val parsed = if (value is String) readJson(value) else value as JSONObject
                validateSave(parsed)
                parsed
            } catch (error: Exception) {
                if (fallback == null) throw error
                val recovered = backup?.optJSONObject(SAVE + id)
                if (recovered == null) {
                    records.remove(id)
                    continue
                }
                recovered
            }
            valid.add(id)
            data.put(SAVE + id, save)
            records.getOrPut(id) { JSONObject().put("id", id).put("name", save.optString("name", id)) }
        }
        require(valid.isNotEmpty())
        for (id in ids - valid.toSet()) data.remove(SAVE + id)
        // A profile created but never opened in 0.4/0.5 has only metadata.
        val active = data.optString(ACTIVE).takeIf { it in valid }
            ?: valid.maxBy { data.getJSONObject(SAVE + it).optLong("lastTick") }
        return data.put(PROFILES, JSONArray(records.values.toList())).put(ACTIVE, active)
    }

    private fun legacy(): JSONObject? {
        val values = LegacyStorage.read(context)
        if (values.isEmpty()) return null
        val data = JSONObject()
        for ((key, value) in values) {
            val decoded = if (key == ACTIVE) value else runCatching { JSONTokener(value).nextValue() }.getOrDefault(value)
            data.put(key, decoded)
        }
        return normalize(data)
    }

    private fun preserve(file: File) {
        val copy = File.createTempFile("unreadable-", ".json", context.noBackupFilesDir)
        file.copyTo(copy, overwrite = true)
    }

    fun load(): JSONObject {
        var damaged = false
        fun candidate(file: File, read: (String) -> JSONObject): JSONObject? {
            if (!file.isFile) return null
            val text = file.readText()
            return try {
                read(text)
            } catch (_: Exception) {
                // Preserve unreadable input before any future automatic write reuses its path.
                preserve(file)
                damaged = true
                null
            }
        }
        val native = candidate(primary) { text ->
            normalize(readJson(text)) {
                preserve(primary)
                notice = context.getString(R.string.save_damaged)
                candidate(snapshot) { decode(readJson(it)) }
            }
        }
        if (native != null) {
            // Existing native profiles take precedence. Settings offers a separate, explicit WebView import.
            if (native.optInt("saveBuild") != BuildConfig.VERSION_CODE) {
                AtomicFile(previous).writeBytes(native.toString().toByteArray())
                if (notice == null) notice = context.getString(R.string.save_update_backup)
            }
            return native
        }
        // AtomicFile may leave a valid .bak or .new if the process died during a write.
        val restored = candidate(File(primary.path + ".bak")) { normalize(readJson(it)) }
            ?: candidate(File(primary.path + ".new")) { normalize(readJson(it)) }
            ?: candidate(snapshot) { decode(readJson(it)) }
            ?: candidate(previous) { normalize(readJson(it)) }
            ?: try { legacy() } catch (_: Exception) { damaged = true; null }
        if (restored != null) {
            notice = context.getString(R.string.save_recovered)
            return restored
        }
        if (damaged) notice = context.getString(R.string.save_damaged)
        return JSONObject().put(PROFILES, JSONArray()).put(ACTIVE, "")
    }

    private fun portable(data: JSONObject): JSONObject {
        val result = JSONObject().put(ACTIVE, data.getString(ACTIVE))
        val profiles = JSONArray()
        for (meta in data.getJSONArray(PROFILES).rows()) {
            val id = meta.getString("id")
            profiles.put(JSONObject(meta, arrayOf("id", "name", "skinId", "createdAt")))
            data.optJSONObject(SAVE + id)?.let { result.put(SAVE + id, JSONObject(it, saveKeys.toTypedArray())) }
            data.optJSONObject(CONFIG + id)?.let { result.put(CONFIG + id, JSONObject(it, configKeys.toTypedArray())) }
        }
        return result.put(PROFILES, profiles)
    }

    fun encode(data: JSONObject): ByteArray = JSONObject().put("format", FORMAT).put("version", VERSION)
        .put("data", portable(data)).toString().toByteArray()

    private fun decode(json: JSONObject): JSONObject {
        // Accept native-game.json from older installations as well as the versioned export.
        val raw = if (json.has("format")) {
            require(json.getString("format") == FORMAT && json.getInt("version") == VERSION)
            json.getJSONObject("data")
        } else json
        val data = portable(normalize(raw))
        for (meta in data.getJSONArray(PROFILES).rows()) {
            val id = meta.getString("id")
            val config = data.optJSONObject(CONFIG + id)
            val skin = config?.optString("currentSkin", meta.optString("skinId", "xiaona")) ?: meta.optString("skinId", "xiaona")
            require(skin.isNotBlank() && '/' !in skin && '\\' !in skin && skin !in listOf(".", ".."))
            if (skin != "xiaona" && !File(context.filesDir, "pet/skins/$skin/skin.json").isFile) {
                meta.put("skinId", "xiaona")
                config?.put("currentSkin", "xiaona")
            }
            for (key in listOf("scale", "lyricSize")) {
                if (config != null && config.has(key)) require(config.optDouble(key).isFinite())
            }
        }
        return data
    }

    fun parse(bytes: ByteArray): JSONObject {
        require(bytes.size in 1..16 * 1024 * 1024)
        return try { decode(readJson(bytes.decodeToString(throwOnInvalidSequence = true))) }
        catch (error: StackOverflowError) { throw IllegalArgumentException("JSON nesting", error) }
    }

    fun findLegacy(): JSONObject? {
        val local = runCatching { if (previous.isFile) decode(readJson(previous.readText())) else null }
        val older = runCatching { legacy()?.let { decode(it) } }
        val old = local.getOrNull()
        val web = older.getOrNull()
        if (old == null && web == null) {
            local.getOrThrow()
            return older.getOrThrow()
        }
        if (old == null) return web
        if (web == null) return old
        return merge(old, web)
    }

    /** Stage additions separately. The running pet continues to use the original active objects. */
    fun merge(current: JSONObject, incoming: JSONObject): JSONObject {
        val next = JSONObject(current, current.keys().asSequence().toList().toTypedArray())
        val records = current.getJSONArray(PROFILES).rows().toMutableList()
        val known = records.mapNotNull { it.optString("importSource").takeIf(String::isNotEmpty) }.toMutableSet()
        val names = records.map { it.optString("name") }.toMutableSet()
        for (meta in incoming.getJSONArray(PROFILES).rows()) {
            val source = meta.getString("id")
            val save = incoming.optJSONObject(SAVE + source)
            val config = incoming.optJSONObject(CONFIG + source)
            val contents = JSONArray().put(meta).put(save).put(config).toString().toByteArray()
            val hash = MessageDigest.getInstance("SHA-256").digest(contents)
            val key = meta.optString("importSource").ifBlank {
                android.util.Base64.encodeToString(hash, android.util.Base64.NO_WRAP)
            }
            if (!known.add(key)) continue
            val id = UUID.randomUUID().toString()
            val base = meta.optString("name", source)
            var name = base
            var number = 2
            while (!names.add(name)) {
                name = "$base ($number)"
                number++
            }
            records.add(JSONObject(meta.toString()).put("id", id).put("name", name).put("importSource", key))
            if (save != null) next.put(SAVE + id, JSONObject(save.toString()))
            if (config != null) next.put(CONFIG + id, JSONObject(config.toString()))
        }
        return next.put(PROFILES, JSONArray(records))
    }

    fun persist(data: JSONObject) {
        data.put("saveBuild", BuildConfig.VERSION_CODE)
        AtomicFile(primary).writeBytes(data.toString().toByteArray())
        try {
            AtomicFile(snapshot).writeBytes(encode(data))
        } catch (_: Exception) {
            notice = context.getString(R.string.save_snapshot_failed)
        }
    }

    private fun AtomicFile.writeBytes(bytes: ByteArray) {
        val stream = startWrite()
        try {
            stream.write(bytes)
            finishWrite(stream)
        } catch (error: Exception) {
            failWrite(stream)
            throw error
        }
    }
}

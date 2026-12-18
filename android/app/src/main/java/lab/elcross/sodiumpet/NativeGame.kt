package lab.elcross.sodiumpet

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.io.FileNotFoundException
import java.time.Instant
import java.time.LocalTime
import java.time.MonthDay
import java.time.ZoneOffset
import java.util.UUID
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlin.random.Random

internal fun JSONArray.rows(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONObject.fillMissing(defaults: JSONObject) {
    for (key in defaults.keys()) {
        if (!has(key) || isNull(key) && !defaults.isNull(key)) put(key, defaults[key])
    }
}

object NativeGame {
    private const val NS = "sodiumpet.android.v1"
    private const val NOT_READY = "NativeGame 尚未初始化，请先在 Application.onCreate 里调用 NativeGame.init(context)"

    private var storeRef: AtomicFile? = null
    private val store: AtomicFile get() = storeRef ?: error(NOT_READY)
    private var homeDir: File? = null
    private var ready = false
    private var data: JSONObject = JSONObject()
    var home: File
        get() = homeDir ?: error(NOT_READY)
        private set(value) { homeDir = value }
    var catalog: JSONObject = JSONObject()
        private set
    var state: JSONObject = JSONObject()
        private set
    var config: JSONObject = JSONObject()
        private set
    /** catalog.json 覆盖后、MOD 叠加前的快照，供编辑模式写回完整列表 */
    private var base: JSONObject = JSONObject()
    val baseItems get() = base.getJSONArray("items").rows()
    val baseJobs get() = base.getJSONArray("jobs").rows()
    var profiles: JSONArray = JSONArray()
        private set
    var activeProfile: String = ""
        private set
    var onConfigChanged: (() -> Unit)? = null
    var onMessage: ((String) -> Unit)? = null
    /** 加载失败的 MOD：文件名 → 原因 */
    val modErrors = linkedMapOf<String, String>()
    private var savedAt = 0L
    private var lastSchedule = ""
    private var nextBark = 0L
    private var nextEvent = 0L
    private var eventUntil = 0L
    private var customEvent: JSONObject? = null
    private val barkTimes = mutableMapOf<String, Long>()
    private var playing = false
    private var defaults: JSONObject = JSONObject()
    /** 等级上限：118 个元素 × 3 轮 */
    const val LEVEL_CAP = 354
    private const val CHEM_BLOCK = 118
    private const val CHEM_BLOCKS_MAX = 3
    /** 两次自动购买之间的最短间隔，避免刷钱 */
    private const val AUTO_BUY_COOLDOWN_MS = 90_000L
    private var lastAutoBuyAt = 0L
    val items get() = catalog.getJSONArray("items").rows()
    val jobs get() = catalog.getJSONArray("jobs").rows()
    val stats get() = state.getJSONObject("stats")
    val level: Int get() {
        var xp = state.optLong("exp")
        var lv = 1
        while (lv < LEVEL_CAP && xp >= requiredXp(lv)) { xp -= requiredXp(lv); lv++ }
        return lv
    }
    val cap get() = 100 + 10 * listOf(5,15,30,50,75,105,140,180,225,275,320).count { level >= it }
    val normal get() = when (config.optString("flavorMode")) {
        "normal" -> true
        "chemistry" -> false
        else -> config.optString("currentSkin", "xiaona") != "xiaona" && skinFlavor() == "normal"
    }

    private fun skinFlavor(): String {
        val id = config.optString("currentSkin")
        if (id.contains('/') || id.contains('\\') || id.contains("..")) return "normal"
        return runCatching { JSONObject(File(home, "skins/$id/skin.json").readText()).optString("flavor", "normal") }.getOrDefault("normal")
    }

    @Synchronized fun init(context: Context) {
        if (ready) return
        home = File(context.filesDir, "pet").apply { mkdirs() }
        storeRef = AtomicFile(File(context.filesDir, "native-game.json"))
        defaults = context.resources.openRawResource(R.raw.game_catalog).bufferedReader().use { JSONObject(it.readText()) }
        reloadCatalog()
        data = try {
            store.openRead().bufferedReader().use { JSONObject(it.readText()) }
        } catch (_: FileNotFoundException) {
            JSONObject().also { result ->
                for ((key, raw) in LegacyStorage.read(context)) {
                    if (key.startsWith("$NS.")) {
                        result.put(key, if (key == "$NS.active") raw else runCatching { JSONTokener(raw).nextValue() }.getOrDefault(raw))
                    }
                }
            }
        }
        profiles = data.optJSONArray("$NS.profiles") ?: JSONArray()
        if (profiles.length() == 0) profiles.put(profile("main", "小钠", "xiaona"))
        data.put("$NS.profiles", profiles)
        val savedId = data.optString("$NS.active")
        activeProfile = profiles.rows().find { it.optString("id") == savedId }?.getString("id") ?: profiles.getJSONObject(0).getString("id")
        loadProfile()
        ready = true
        flush()
    }

    fun isReady(): Boolean = ready

    fun reloadCatalog() {
        catalog = JSONObject(defaults.toString())
        val user = File(home, "catalog.json")
        if (user.isFile) runCatching { JSONObject(user.readText()) }.getOrNull()?.let { overrides ->
            for (key in listOf("items", "jobs", "levels", "customEvents", "periodic", "periodicSchemes")) {
                if (!overrides.has(key)) continue
                if (key in listOf("items", "jobs") && (overrides.optJSONArray(key)?.length() ?: 0) == 0) continue
                catalog.put(key, overrides[key])
            }
            for ((key, removeKey) in mapOf("items" to "removeItems", "jobs" to "removeJobs")) {
                val removed = overrides.optJSONArray(removeKey) ?: continue
                val ids = (0 until removed.length()).map { removed.optString(it) }.toSet()
                catalog.put(key, JSONArray(catalog.getJSONArray(key).rows().filterNot { it.optString("id") in ids }))
            }
        }
        base = JSONObject(catalog.toString())
        modErrors.clear()
        val mods = File(home, "mods").listFiles()
            ?.filter { it.isFile && it.extension.equals("json", true) }
            ?.sortedBy { it.name } ?: return
        for (file in mods) {
            val mod = runCatching { JSONObject(file.readText()) }.getOrNull()
            if (mod == null) {
                modErrors[file.name] = "不是有效的 JSON 对象"
                continue
            }
            val reason = validateMod(mod)
            if (reason != null) {
                modErrors[file.name] = reason
                continue
            }
            mod.optJSONObject("levels")?.let { overrides ->
                val levels = catalog.optJSONObject("levels") ?: JSONObject().also { catalog.put("levels", it) }
                for (flavor in listOf("chemistry", "normal")) {
                    val patch = overrides.optJSONObject(flavor) ?: continue
                    val entries = levels.optJSONObject(flavor) ?: JSONObject().also { levels.put(flavor, it) }
                    for (id in patch.keys()) {
                        val fields = patch.optJSONObject(id) ?: continue
                        val entry = entries.optJSONObject(id) ?: JSONObject().also { entries.put(id, it) }
                        for (key in fields.keys()) entry.put(key, fields.get(key))
                    }
                }
            }
            for ((key, remove) in mapOf("items" to "removeItems", "jobs" to "removeJobs")) {
                val records = catalog.getJSONArray(key).rows().associateByTo(linkedMapOf()) { it.optString("id") }
                val removed = mod.optJSONArray(remove)
                if (removed != null) for (i in 0 until removed.length()) records.remove(removed.optString(i))
                for (entry in mod.optJSONArray(key)?.rows().orEmpty()) {
                    val id = entry.optString("id").takeIf { it.isNotBlank() } ?: continue
                    val merged = records.getOrPut(id) { JSONObject() }
                    for (k in entry.keys()) merged.put(k, entry[k])
                }
                if (records.isNotEmpty()) catalog.put(key, JSONArray(records.values.toList()))
            }
        }
    }

    /** MOD 结构校验：返回 null 表示通过，否则是给用户看的原因 */
    fun validateMod(mod: JSONObject): String? {
        for (key in listOf("items", "jobs")) {
            if (!mod.has(key)) continue
            val entries = mod.optJSONArray(key) ?: return "$key 需要数组"
            for (i in 0 until entries.length()) {
                val entry = entries.optJSONObject(i) ?: return "$key 第 ${i + 1} 项不是对象"
                if (entry.optString("id").isBlank()) return "$key 第 ${i + 1} 项缺少 id"
                if (entry.optString("name").isBlank()) return "$key 第 ${i + 1} 项缺少 name"
            }
        }
        for (key in listOf("removeItems", "removeJobs")) {
            if (!mod.has(key)) continue
            val entries = mod.optJSONArray(key) ?: return "$key 需要字符串数组"
            for (i in 0 until entries.length()) {
                if (entries.opt(i) !is String) return "$key 需要字符串数组"
            }
        }
        if (mod.has("levels") && mod.opt("levels") !is JSONObject) return "levels 需要对象"
        return null
    }

    private fun profile(id: String, name: String, skin: String) = JSONObject()
        .put("id", id).put("name", name).put("skinId", skin).put("createdAt", System.currentTimeMillis())

    fun profileKey(kind: String) = "$NS.$kind.$activeProfile"
    private fun loadProfile() {
        val meta = profiles.rows().first { it.optString("id") == activeProfile }
        val now = System.currentTimeMillis()
        data.put("$NS.active", activeProfile)
        val baseSave = JSONObject(defaults.getJSONObject("save").toString())
            .put("name", meta.optString("name", "小钠")).put("createdAt", now).put("lastTick", now)
        state = data.optJSONObject(profileKey("save")) ?: baseSave
        state.fillMissing(baseSave)
        state.getJSONObject("stats").fillMissing(baseSave.getJSONObject("stats"))
        if (!state.optBoolean("countersFixed")) {
            // 旧存档统计修复（上游 v0.2.11）：早期数据里购买次数没记全，导致「使用 > 购买」；一次性把 buy: 补齐到 use:
            val counters = state.getJSONObject("counters")
            for (key in counters.keys().asSequence().toList()) {
                if (!key.startsWith("use:")) continue
                val used = counters.optInt(key)
                val buyKey = "buy:" + key.removePrefix("use:")
                if (counters.optInt(buyKey) < used) counters.put(buyKey, used)
            }
            state.put("countersFixed", true)
        }
        val baseConfig = JSONObject(defaults.getJSONObject("config").toString()).put("currentSkin", meta.optString("skinId", "xiaona"))
        config = data.optJSONObject(profileKey("config")) ?: baseConfig
        val oldTheme = config.optString("themeMode")
        config.fillMissing(baseConfig)
        if (oldTheme in listOf("day", "night")) config.put("theme", oldTheme)
        config.put("scale", config.optDouble("scale", 0.75).coerceIn(0.5, 1.5))
        data.put(profileKey("config"), config).put(profileKey("save"), state)
        applyElapsed(now, online = false)
        nextBark = now + 90_000
        nextEvent = now + 150_000
        eventUntil = 0
        lastSchedule = ""
        barkTimes.clear()
    }
    @Synchronized fun createProfile(name: String, skin: String = "xiaona"): String {
        val id = UUID.randomUUID().toString()
        val meta = profile(id, name.trim().ifEmpty { "新档案" }, skin)
        profiles.put(meta)
        flush()
        return id
    }
    @Synchronized fun switchProfile(id: String) {
        if (id == activeProfile || profiles.rows().none { it.optString("id") == id }) return
        applyElapsed(System.currentTimeMillis(), online = playing)
        activeProfile = id
        loadProfile()
        flush()
        onConfigChanged?.invoke()
    }
    @Synchronized fun renameProfile(id: String, name: String) {
        if (name.isBlank()) return
        val meta = profiles.rows().find { it.optString("id") == id } ?: return
        meta.put("name", name.trim())
        data.optJSONObject("$NS.save.$id")?.put("name", name.trim())
        flush()
    }
    @Synchronized fun deleteProfile(id: String) {
        if (id == activeProfile) return
        val i = profiles.rows().indexOfFirst { it.optString("id") == id }
        if (i < 0) return
        profiles.remove(i)
        listOf("save","config","llm","chatlog","photos","files").forEach { data.remove("$NS.$it.$id") }
        flush()
    }
    @Synchronized fun configure(patch: JSONObject) {
        for (k in patch.keys()) config.put(k, patch[k])
        config.put("scale", config.optDouble("scale", 0.75).coerceIn(0.5, 1.5))
        if (patch.has("theme")) config.put("themeMode", config.optString("theme"))
        if (!config.optBoolean("eventsEnabled", true)) eventUntil = 0
        if (patch.has("currentSkin")) profiles.rows().find { it.optString("id") == activeProfile }?.put("skinId", config.getString("currentSkin"))
        flush()
        onConfigChanged?.invoke()
    }
    fun read(key: String): Any? = data.opt(key)
    @Synchronized fun write(key: String, value: Any) { data.put(key, value); flush() }
    @Synchronized fun flush() {
        val output = store.startWrite()
        try {
            output.write(data.toString().toByteArray(Charsets.UTF_8))
            store.finishWrite(output)
            savedAt = System.currentTimeMillis()
        } catch (e: Exception) { store.failWrite(output); throw e }
    }
    fun requiredXp(level: Int) = 50L + (level - 1) * 15
    fun xpAt(level: Int) = (level - 1L) * (100L + (level - 2L) * 15L) / 2
    /**
     * 化学等级对应的显示段：前几段固定 118（Og），最后一段是当前元素。
     * Lv.1 → [1]；Lv.118 → [118]；Lv.119 → [118, 1]；Lv.237 → [118, 118, 1]；Lv.354 → [118, 118, 118]。
     */
    fun chemLevelBlocks(level: Int): List<Int> {
        val lv = level.coerceIn(1, LEVEL_CAP)
        val blocks = minOf(CHEM_BLOCKS_MAX, (lv - 1) / CHEM_BLOCK + 1)
        return List(blocks - 1) { CHEM_BLOCK } + (((lv - 1) % CHEM_BLOCK) + 1)
    }
    fun itemName(it: JSONObject) = if (normal) it.optString("nameNormal", it.optString("name")) else it.optString("name")
    fun itemDesc(it: JSONObject) = if (normal) it.optString("descNormal", it.optString("desc")) else it.optString("desc")
    fun statLabel(key: String): String = catalog.getJSONObject("labels").getJSONObject(if (normal) "normal" else "chemistry").optString(key, key)
    fun categoryLabel(key: String): String = catalog.getJSONObject("categories").getJSONObject(if (normal) "normal" else "chemistry").optString(key, key)
    fun today(): String = Instant.now().atZone(ZoneOffset.UTC).toLocalDate().toString()
    fun special(): JSONObject {
        val pool = items
        val hash = today().fold(0) { h, c -> (h * 31 + c.code) % 100000 }
        return pool[hash % pool.size]
    }
    fun discount(item: JSONObject) = (0.7 * item.optInt("price")).roundToInt()
    /** 收藏的物品 id（商店/背包里点 ☆ 收藏），存在当前档案的 config 里，换档案互不影响 */
    fun favoriteItems(): Set<String> {
        val array = config.optJSONArray("favItems") ?: return emptySet()
        return (0 until array.length()).mapNotNull { array.optString(it).takeIf(String::isNotBlank) }.toSet()
    }
    fun isFavoriteItem(id: String) = id in favoriteItems()
    /** 切换收藏，返回切换后是否已收藏 */
    @Synchronized fun toggleFavoriteItem(id: String): Boolean {
        val favorites = favoriteItems().toMutableSet()
        val added = if (id in favorites) { favorites.remove(id); false } else { favorites.add(id); true }
        config.put("favItems", JSONArray(favorites.toList()))
        flush()
        return added
    }
    private fun addStat(key: String, delta: Double) {
        if (stats.has(key) && delta.isFinite()) stats.put(key, (stats.optDouble(key) + delta).coerceIn(0.0, cap.toDouble()))
    }
    fun applyEffects(effects: JSONObject) {
        for (key in effects.keys()) addStat(key, effects.optDouble(key, 0.0))
        flush()
    }
    private fun count(key: String) {
        val counters = state.getJSONObject("counters")
        counters.put(key, counters.optInt(key) + 1)
    }
    fun log(message: String) {
        val entries = state.getJSONArray("log")
        val result = JSONArray().put(LocalTime.now().toString().take(5) + " " + message)
        for (i in 0 until minOf(59, entries.length())) result.put(entries[i])
        state.put("log", result)
    }
    private fun applyElapsed(now: Long, online: Boolean) {
        val dt = (now - state.optLong("lastTick", now)).coerceIn(0L, 43_200_000L)
        state.put("lastTick", now)
        if (online) state.put("playtimeMs", state.optLong("playtimeMs") + dt)
        val minutes = dt / 60_000.0 * if (online) 1.0 else 0.5
        val asleep = state.optBoolean("sleeping")
        val speed = if (asleep) 0.5 else 1.0
        addStat("satiety", -0.22 * minutes * speed)
        addStat("paraffin", -0.30 * minutes * speed)
        addStat("oxidation", (if (stats.optDouble("paraffin") < 20) 0.30 else 0.15) * minutes * speed)
        addStat("electron", (if (asleep) 0.35 else -0.25) * minutes)
        val low = stats.optDouble("satiety") < 20 || stats.optDouble("oxidation") > 70
        addStat("mood", (if (asleep) 0.05 else if (low) -0.18 else -0.12) * minutes)
        addStat("bond", -0.05 * minutes * speed)
        val job = state.optJSONObject("job") ?: return
        if (job.optLong("endAt") > now) return
        val mult = minOf(2.0, 1.0 + level / 5 * 0.05)
        for ((key, reward) in mapOf("money" to "coin", "exp" to "exp"))
            state.put(key, state.optLong(key) + (job.optDouble(reward) * mult).roundToInt())
        addStat("electron", -job.optDouble("electron"))
        addStat("satiety", -job.optDouble("satiety"))
        addStat("mood", job.optDouble("mood", 0.0))
        state.put("jobsDone", state.optInt("jobsDone") + 1).put("job", JSONObject.NULL)
        count("job:" + job.optString("id"))
        log("完成" + job.optString("name"))
        if (online && Random.nextDouble() < 0.12) accident()
    }
    private fun accident() {
        val cases = catalog.getJSONArray("accidents").rows()
        val picked = cases.flatMap { a -> List(a.optInt("weight")) { a } }.random()
        if (!state.optBoolean("accidentForgiven")) {
            state.put("accidentForgiven", true)
            log("第一次翻车，老师免罚")
        } else {
            state.put("money", maxOf(0L, state.optLong("money") + picked.optInt("money")))
            addStat("mood", picked.optDouble("mood", 0.0))
            addStat("oxidation", picked.optDouble("oxidation", 0.0))
            log(picked.optString("name"))
            onMessage?.invoke(picked.optString("bark"))
        }
    }
    @Synchronized fun tick() {
        val now = System.currentTimeMillis()
        applyElapsed(now, online = playing)
        playing = true
        val minute = LocalTime.now().toString().take(5)
        if (minute != lastSchedule) {
            lastSchedule = minute
            if (minute == config.optString("sleepAt") && state.isNull("job")) state.put("sleeping", true)
            if (minute == config.optString("wakeAt")) state.put("sleeping", false)
        }
        autoBuy(now)
        advanceEvents(now)
        if (now >= nextBark) {
            nextBark = now + Random.nextLong(55_000, 135_001)
            speak(now)
        }
        if (now - savedAt >= 15_000) { achievements(); flush() }
    }
    @Synchronized fun stop() {
        if (!playing) return
        applyElapsed(System.currentTimeMillis(), online = true)
        playing = false
        flush()
    }
    private fun buy(item: JSONObject, price: Int): Boolean {
        val money = state.optLong("money")
        if (price < 0 || money < price) return false
        val id = item.getString("id")
        val bag = state.getJSONObject("inventory")
        state.put("money", money - price)
        bag.put(id, bag.optInt(id) + 1)
        count("buy:$id")
        return true
    }
    /** 吃掉/用掉背包里的一件物品（不写日志）；库存不足返回 false。 */
    private fun consume(item: JSONObject): Boolean {
        val id = item.getString("id")
        val bag = state.getJSONObject("inventory")
        val stock = bag.optInt(id)
        if (stock < 1) return false
        bag.put(id, stock - 1)
        val effects = item.optJSONObject("effects") ?: JSONObject()
        val factor = if (item.optBoolean("liked")) 1.2 else 1.0
        for (key in effects.keys()) addStat(key, (effects.optDouble(key) * factor).roundToInt().toDouble())
        state.put("exp", state.optLong("exp") + item.optInt("exp", (item.optInt("price") / 4.0).roundToInt().coerceIn(2,15)))
        count("use:$id")
        return true
    }
    /**
     * 自动购买（对齐上游 v0.2.11）：按最紧急的状态需求挑一件买得起的道具，买完立刻用。
     * 覆盖饱食 / 石蜡油 / 电子 / 心情偏低与氧化（脏污）偏高，好感度不作为触发条件；
     * 优先挑库存里没有的、便宜的，再在前几个候选里随机，避免总买同一种；两次之间至少间隔 90 秒。
     */
    private fun autoBuy(now: Long) {
        if (!config.optBoolean("autoBuy") || !state.isNull("job") || state.optBoolean("sleeping")) return
        if (now - lastAutoBuyAt <= AUTO_BUY_COOLDOWN_MS) return
        val st = stats
        val needs = listOf(
            "satiety" to if (st.optDouble("satiety") < 30) 30 - st.optDouble("satiety") else 0.0,
            "paraffin" to if (st.optDouble("paraffin") < 25) 25 - st.optDouble("paraffin") else 0.0,
            "electron" to if (st.optDouble("electron") < 25) 25 - st.optDouble("electron") else 0.0,
            "mood" to if (st.optDouble("mood") < 30) 30 - st.optDouble("mood") else 0.0,
            "oxidation" to if (st.optDouble("oxidation") > 70) st.optDouble("oxidation") - 70 else 0.0
        )
        val key = needs.filter { it.second > 0 }.maxByOrNull { it.second }?.first ?: return
        val boost = if (key == "oxidation") -1 else 1
        val money = state.optLong("money")
        val inventory = state.getJSONObject("inventory")
        val candidates = items.filter { item ->
            if (item.optInt("price") > money) return@filter false
            val effects = item.optJSONObject("effects") ?: return@filter false
            val value = effects.optDouble(key, 0.0)
            if (if (boost == 1) value <= 0.0 else value >= 0.0) return@filter false
            // 别买会明显加重氧化（脏污）的东西
            if (effects.optDouble("oxidation", 0.0) > 12) return@filter false
            true
        }.sortedWith(compareBy<JSONObject> { if (inventory.optInt(it.optString("id")) > 0) 1 else 0 }.thenBy { it.optInt("price") })
        val pick = if (candidates.isEmpty()) null else candidates[Random.nextInt(minOf(candidates.size, 4))]
        if (pick == null || !buy(pick, pick.optInt("price"))) return
        lastAutoBuyAt = now
        log("自动购买了" + itemName(pick))
        if (consume(pick)) log("使用了" + itemName(pick))
        onMessage?.invoke("（自己翻出钱包）有点" + statLabel(key) + "的问题，买个" + itemName(pick) + "~ (๑´ڡ`๑)")
    }
    @Synchronized fun action(name: String, payload: String = ""): String {
        val now = System.currentTimeMillis()
        val cooldowns = state.getJSONObject("cooldowns")
        val message = when(name) {
            "pet" -> {
                if (eventUntil > now) return resolveEvent()
                if (now < cooldowns.optLong("pet")) return "再摸就秃了"
                addStat("mood", 4.0); addStat("bond", 1.0)
                cooldowns.put("pet", now + 20_000)
                "被摸了摸头"
            }
            "rest" -> {
                if (now < cooldowns.optLong("rest")) return "还要等 ${ceil((cooldowns.optLong("rest") - now) / 1000.0).toInt()} 秒"
                addStat("electron", 25.0)
                cooldowns.put("rest", now + 180_000)
                "休息了一会儿"
            }
            "sleep" -> {
                val sleeping = !state.optBoolean("sleeping")
                state.put("sleeping", sleeping)
                if (sleeping) "晚安……" else "我醒了"
            }
            "buy", "daily:buy" -> {
                val item = if (name == "daily:buy") special() else items.find { it.optString("id") == payload } ?: return "没有这件商品"
                if (!buy(item, if (name == "daily:buy") discount(item) else item.optInt("price"))) return "金币不够啦"
                "购买了" + itemName(item)
            }
            "use" -> {
                val item = items.find { it.optString("id") == payload } ?: return "没有这件商品"
                if (!consume(item)) return "背包里没有了"
                "使用了" + itemName(item)
            }
            "work" -> {
                if (!state.isNull("job")) return "已经有进行中的活动"
                val input = if (payload.startsWith("{")) runCatching { JSONObject(payload) }.getOrNull() else null
                val id = input?.optString("id") ?: payload
                val job = jobs.find { it.optString("id") == id } ?: return "没有这份工作"
                val need = job.optInt("level", 1).coerceAtLeast(1)
                if (level < need) return "需要 Lv.$need"
                val mult = (input?.optInt("mult", 1) ?: 1).coerceIn(1,(level/need).coerceIn(1,10))
                val active = JSONObject(job.toString()).put("name", itemName(job)).put("startAt", now)
                    .put("endAt", now + job.optLong("minutes") * 60_000).put("mult", mult)
                for (k in listOf("exp","coin","mood","electron","satiety")) active.put(k, job.optInt(k) * mult)
                state.put("job", active)
                "开始" + itemName(job) + "（×$mult）"
            }
            "canceljob" -> {
                if (state.isNull("job")) return "当前没有进行中的活动"
                state.put("job", JSONObject.NULL)
                "已取消当前活动"
            }
            "daily:gift" -> {
                val day = today()
                if (state.optString("dailyGiftDay") == day) return "今天的礼包已经领过了"
                state.put("dailyGiftDay", day).put("money", state.optLong("money") + 30)
                "领取每日礼包 +30"
            }
            "birthday:set" -> {
                if (runCatching { MonthDay.parse("--$payload") }.isFailure) return "请输入有效的月和日"
                val remaining = 30 * 86_400_000L - (now - state.optLong("birthdaySetAt"))
                if (remaining > 0) return "一个月只能改一次，还要等 ${ceil(remaining/86_400_000.0).toInt()} 天"
                state.put("birthday", payload).put("birthdaySetAt", now)
                "生日已设为 $payload"
            }
            "photo:capture" -> { count(name); "拍下了照片" }
            "event:preview" -> { startEvent(now, null); return "桌上有水，快帮我擦干！" }
            "event:resolve" -> return resolveEvent()
            else -> return "未知操作"
        }
        log(message)
        achievements()
        flush()
        return message
    }

    private fun achievements() {
        val unlocked = state.getJSONObject("achievements")
        val counters = state.getJSONObject("counters")
        val counts = counters.keys().asSequence().associateWith { counters.optInt(it) }
        val countsByJob = jobs.groupBy { it.optString("kind") }.mapValues { (_, list) -> list.sumOf { counts["job:" + it.optString("id")] ?: 0 } }
        val countsByCategory = items.groupBy { it.optString("category") }.mapValues { (_, list) -> list.sumOf { counts["use:" + it.optString("id")] ?: 0 } }
        val metrics = mapOf("job" to state.optLong("jobsDone"), "money" to state.optLong("money"), "lv" to level.toLong(),
            "bond" to stats.optLong("bond"), "hour" to state.optLong("playtimeMs") / 3_600_000, "oil" to (counters.optLong("use:oil") + counters.optLong("use:oil_plus")),
            "photo" to counters.optLong("photo:capture"), "book" to (countsByCategory["book"] ?: 0).toLong(), "gift" to (countsByCategory["gift"] ?: 0).toLong(),
            "use" to counts.filterKeys { it.startsWith("use:") }.values.sum().toLong(), "buy" to counts.filterKeys { it.startsWith("buy:") }.values.sum().toLong())
        for (a in catalog.getJSONArray("achievements").rows()) {
            val id = a.getString("id")
            if (unlocked.has(id)) continue
            val prefix = id.takeWhile { !it.isDigit() }
            val goal = a.optInt("goal", id.drop(prefix.length).trimEnd('k').toIntOrNull() ?: 0)
            val met = when (id) {
                "first_job" -> state.optInt("jobsDone") > 0
                "birthday_set" -> state.optString("birthday").length == 5
                else -> (metrics[prefix] ?: countsByJob[prefix]?.toLong() ?: 0L) >= goal * if (id.endsWith("k")) 1000 else 1
            }
            if (met) { unlocked.put(id, System.currentTimeMillis()); log("解锁成就 · " + a.getString("title")) }
        }
    }

    private fun advanceEvents(now: Long) {
        if (eventUntil != 0L && now >= eventUntil) {
            eventUntil = 0L
            val event = customEvent
            applyEffects(event?.optJSONObject("onTimeout") ?: if (event == null) JSONObject().put("mood", -10).put("oxidation", 15) else JSONObject())
            onMessage?.invoke(event?.optString("timeoutText")?.takeIf { it.isNotBlank() } ?: "没来得及处理……")
            customEvent = null
        }
        if (!config.optBoolean("eventsEnabled", true) || now < nextEvent) return
        val events = catalog.optJSONArray("customEvents")?.rows()?.filter { it.optBoolean("enabled",true) }.orEmpty()
        val event = events.randomOrNull()
        nextEvent = now + (event?.optLong("everyMin")?.coerceAtLeast(1)?.times(60_000L) ?: Random.nextLong(150_000,300_001))
        if (!state.optBoolean("sleeping") && state.isNull("job") && (event != null || Random.nextDouble() < 0.35)) startEvent(now, event)
    }
    private fun startEvent(now: Long, event: JSONObject?) {
        customEvent = event
        eventUntil = now + (event?.optInt("durationSec",10) ?: 10).coerceAtLeast(1) * 1000L
        onMessage?.invoke(event?.optString("text")?.takeIf { it.isNotBlank() } ?: "桌上有水！轻点帮我擦干。")
    }
    private fun resolveEvent(): String {
        if (eventUntil == 0L) return "当前没有事件"
        eventUntil = 0L
        val event = customEvent
        customEvent = null
        applyEffects(event?.optJSONObject("onResolve") ?: if (event == null) JSONObject().put("mood",8).put("oxidation",-12) else JSONObject())
        return event?.optString("resolveText")?.takeIf { it.isNotBlank() } ?: "处理好啦，谢谢你！"
    }
    private fun speak(now: Long) {
        if (state.optBoolean("sleeping") || eventUntil != 0L) return
        val hour = LocalTime.now().hour
        val working = !state.isNull("job")
        val ready = catalog.getJSONArray("barks").rows().filter { bark ->
            val whenTo = bark.optJSONObject("when") ?: JSONObject()
            val id = bark.optString("id")
            val from = whenTo.optInt("hourFrom",0)
            val to = whenTo.optInt("hourTo",23)
            val inHours = if (from <= to) hour in from..to else hour >= from || hour <= to
            now - (barkTimes[id] ?: 0) >= bark.optLong("cooldown") &&
                stats.optDouble("satiety") <= whenTo.optDouble("maxSatiety", Double.MAX_VALUE) &&
                stats.optDouble("oxidation") >= whenTo.optDouble("minOxidation", 0.0) &&
                stats.optDouble("electron") <= whenTo.optDouble("maxElectron", Double.MAX_VALUE) &&
                stats.optDouble("mood") in whenTo.optDouble("minMood",0.0)..whenTo.optDouble("maxMood", Double.MAX_VALUE) &&
                (!whenTo.has("working") || working == whenTo.optBoolean("working")) &&
                (!whenTo.optBoolean("idle") || !working) &&
                inHours
        }
        val priority = ready.maxOfOrNull { it.optInt("priority") } ?: return
        val selected = ready.filter { it.optInt("priority") >= priority - 15 }.random()
        val id = selected.getString("id")
        barkTimes[id] = now
        val fallback = selected.getString("text")
        onMessage?.invoke(if (normal) catalog.getJSONObject("normalBarks").optString(id, fallback) else fallback)
    }
}

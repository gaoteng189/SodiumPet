package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.*
import org.json.JSONObject
import kotlin.math.roundToInt

class NativeGamePages(private val activity: UiActivity) {
    private val game = NativeGame
    private lateinit var page: NativePage
    private var tab = "panel"
    private var shopCategory = ""
    private var feedCategory = ""
    private var effect = ""
    private var kind = "work"
    private var summary = true
    private var periodicStyle: JSONObject? = null

    fun show(page: NativePage, tab: String) {
        this.page = page
        this.tab = tab
        when (tab) {
            "feed", "shop" -> inventory(tab == "shop")
            "interact", "work" -> interactions()
            "detail" -> detail()
            else -> overview()
        }
    }
    private fun refresh() {
        page.body.removeAllViews()
        show(page, tab)
    }
    private fun act(key: String, payload: String = "") {
        val message = game.action(key, payload)
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
        refresh()
    }
    private fun group(): LinearLayout = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(page.dp(16),page.dp(12),page.dp(16),page.dp(12))
        background = GradientDrawable().apply { cornerRadius = page.dp(14).toFloat(); setColor(page.colors.surface2) }
        page.body.addView(this, LinearLayout.LayoutParams(-1,-2).apply { bottomMargin = page.dp(10) })
    }
    private fun label(parent: LinearLayout, value: String, size: Float = 14f, strong: Boolean = false): TextView = TextView(activity).apply {
        text = value
        textSize = size
        setTextColor(if (strong) page.colors.onSurface else page.colors.onVariant)
        if (strong) setTypeface(typeface, Typeface.BOLD)
        setPadding(0,page.dp(3),0,page.dp(3))
        parent.addView(this)
    }
    private fun picker(title: String, options: Map<String,String>, current: String, select: (String)->Unit) {
        val keys = options.keys.toList()
        page.button(title + "　" + (options[current] ?: "")) {
            AlertDialog.Builder(activity).setTitle(title).setSingleChoiceItems(options.values.toTypedArray(), keys.indexOf(current)) { dialog, index ->
                dialog.dismiss()
                select(keys[index])
                refresh()
            }.setNegativeButton("关闭",null).show()
        }
    }
    private fun overview() {
        val lv = game.level
        val element = elementAt(lv)
        page.title(game.state.optString("name","小钠"))
        val xp = game.state.optLong("exp") - game.xpAt(lv)
        val header = group()
        label(header, if (game.normal) "Lv.$lv" else "Lv.$lv　" + element.optString("symbol") + " · " + element.optString("name"), 20f, true)
        label(header, "经验 $xp / ${game.requiredXp(lv)}　　经费 ◆ ${game.state.optLong("money")}")
        label(header, status(), 14f)
        page.section("状态")
        progress()
        jobStatus()
        page.button("查看详情与周期表") { activity.navigate("detail") }
        val unlocked = game.state.getJSONObject("achievements")
        val list = game.catalog.getJSONArray("achievements").rows()
        page.button("成就　${unlocked.length()} / ${list.size}") {
            val names = list.map { a ->
                val done = unlocked.has(a.getString("id"))
                (if (done) a.optString("icon") else "○") + "  " + a.getString("title") + "\n" + a.optString("desc")
            }
            AlertDialog.Builder(activity).setTitle("成就").setItems(names.toTypedArray(), null).setPositiveButton("关闭", null).show()
        }
    }
    private fun status(): String {
        val s = game.stats
        return when {
            game.state.optBoolean("sleeping") -> "睡觉中"
            !game.state.isNull("job") -> "活动中 · " + game.state.getJSONObject("job").getString("name")
            s.optDouble("electron") < 15 -> if (game.normal) "有些疲倦" else "有点晕正电荷…（Na⁺ 态）"
            s.optDouble("oxidation") > 75 -> if (game.normal) "该洗澡了" else "表面发暗了，要抛光"
            s.optDouble("satiety") < 20 -> "肚子在叫"
            s.optDouble("mood") > 75 -> "心情很好"
            else -> "还好"
        }
    }
    private fun progress() {
        val card = group()
        val bars = mutableListOf<Pair<TextView,ProgressBar>>()
        for (k in statKeys) {
            val value = game.stats.optDouble(k,0.0).roundToInt()
            val name = label(card, "${game.statLabel(k)}　$value / ${game.cap}")
            val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
                max = game.cap
                progress = value
                progressTintList = ColorStateList.valueOf(Color.parseColor(game.catalog.getJSONObject("stats").getJSONObject(k).getString("color")))
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
            bars.add(name to bar)
            card.addView(bar, LinearLayout.LayoutParams(-1,page.dp(6)).apply { bottomMargin = page.dp(7) })
        }
        card.postDelayed(object : Runnable {
            override fun run() {
                if (!card.isAttachedToWindow) return
                val cap = game.cap
                for ((i, pair) in bars.withIndex()) {
                    val key = statKeys[i]
                    val value = game.stats.optDouble(key,0.0).roundToInt()
                    if (pair.second.progress == value && pair.second.max == cap) continue
                    pair.first.text = "${game.statLabel(key)}　$value / $cap"
                    pair.second.max = cap
                    pair.second.setProgress(value,true)
                }
                card.postDelayed(this,1000)
            }
        },1000)
    }
    private fun jobStatus() {
        val job = game.state.optJSONObject("job") ?: return
        val end = job.optLong("endAt")
        page.section("进行中 · " + job.optString("name"))
        val timer = page.text("")
        val update = object : Runnable {
            override fun run() {
                if (!timer.isAttachedToWindow) return
                val seconds = ((end - System.currentTimeMillis() + 999) / 1000).coerceAtLeast(0)
                timer.text = "剩余 ${seconds/60} 分 ${seconds%60} 秒"
                if (seconds == 0L && game.state.isNull("job")) refresh()
                else timer.postDelayed(this,1000)
            }
        }
        timer.post(update)
        page.button("取消当前活动") { act("canceljob") }
    }
    private fun inventory(shop: Boolean) {
        val bag = game.state.getJSONObject("inventory")
        page.title(if (shop) "商店" else "背包")
        page.text("经费 ◆ ${game.state.optLong("money")}")
        if (shop) {
            val item = game.special()
            page.section("今日特价")
            page.button("${game.itemName(item)}　◆ ${game.discount(item)}") { itemDialog(item, "daily:buy") }
            val claimed = game.state.optString("dailyGiftDay") == game.today()
            page.button(if (claimed) "今日礼包已领取" else "领取每日礼包 · 经费 +30") { act("daily:gift") }.isEnabled = !claimed
        }
        val categories = linkedMapOf("" to "全部")
        for (key in listOf("meal","drink","drug","gear","book","gift")) categories[key] = game.categoryLabel(key)
        val category = if (shop) shopCategory else feedCategory
        picker("物品分类", categories, category) { if (shop) shopCategory = it else feedCategory = it }
        if (shop) picker("效果", linkedMapOf("" to "全部").apply { statKeys.forEach { put(it,game.statLabel(it)) }; put("exp", "经验") },effect) { effect = it }
        val filtered = game.items.filter { item ->
            (shop || bag.optInt(item.getString("id")) > 0) && (category.isEmpty() || category == item.optString("category")) &&
                (!shop || effect.isEmpty() || if (effect == "exp") item.optInt("exp") > 0 else item.optJSONObject("effects")?.has(effect) == true)
        }
        page.section(if (shop) "商品 · ${filtered.size}" else "持有物品 · ${filtered.size}")
        if (filtered.isEmpty()) page.text(if (shop) "这个分类暂无商品" else "背包里还没有这类物品")
        for (item in filtered) {
            val id = item.getString("id")
            val stock = if (shop) "◆ ${item.optInt("price")}" else "×${bag.optInt(id)}"
            val icon = item.optString("icon").takeUnless { it.startsWith("img:") || it.startsWith("sticker:") }.orEmpty()
            page.button("$icon  ${game.itemName(item)}　$stock") { itemDialog(item, if (shop) "buy" else "use") }
        }
    }
    private fun itemDialog(item: JSONObject, action: String) {
        val effects = item.optJSONObject("effects") ?: JSONObject()
        val details = effects.keys().asSequence().map { key ->
            val delta = (effects.optDouble(key) * if (item.optBoolean("liked")) 1.2 else 1.0).roundToInt()
            game.statLabel(key) + (if (delta >= 0) " +" else " ") + delta
        }.toList()
        val price = if (action == "daily:buy") game.discount(item) else item.optInt("price")
        val cost = if (action != "use") "\n价格　◆ $price" else ""
        val xp = item.optInt("exp", (item.optInt("price") / 4.0).roundToInt().coerceIn(2,15))
        val text = game.itemDesc(item) + "\n\n" + (details + "经验 +$xp").joinToString("　") + cost
        AlertDialog.Builder(activity).setTitle(game.itemName(item)).setMessage(text)
            .setPositiveButton(if (action == "use") "使用" else "购买") { _, _ -> act(action,item.getString("id")) }
            .setNegativeButton("取消",null).show()
    }
    private fun interactions() {
        page.title("互动")
        jobStatus()
        val names = linkedMapOf("work" to "工作", "study" to "学习", "play" to "玩耍")
        picker("活动类型",names,kind) { kind = it }
        for (job in game.jobs.filter { it.optString("kind") == kind }) {
            val requirement = job.optInt("level",1)
            val info = if (game.level < requirement) "Lv.$requirement 解锁" else "${job.optInt("minutes")} 分钟"
            page.button("${game.itemName(job)}　$info") {
                val mult = (game.level / requirement.coerceAtLeast(1)).coerceIn(1,10)
                var selected = 1
                val dialog = AlertDialog.Builder(activity).setTitle(game.itemName(job))
                    .setNegativeButton("关闭",null)
                if (game.level < requirement || !game.state.isNull("job")) {
                    dialog.setMessage(game.itemDesc(job) + "\n\n" + if (game.level < requirement) "需要 Lv.$requirement" else "请先完成或取消当前活动")
                } else {
                    val factor = minOf(2.0, 1.0 + game.level / 5 * 0.05)
                    fun rewards(m:Int) = "经费 ${(job.optInt("coin") * m * factor).roundToInt()}　经验 ${(job.optInt("exp") * m * factor).roundToInt()}"
                    if (mult > 1) dialog.setSingleChoiceItems((1..mult).map { "×$it　" + rewards(it) }.toTypedArray(),0) { _, i -> selected = i + 1 }
                    else dialog.setMessage(game.itemDesc(job) + "\n\n" + rewards(1))
                    dialog.setPositiveButton("开始" + names[kind]) { _,_ -> act("work",JSONObject().put("id",job.getString("id")).put("mult",selected).toString()) }
                }
                dialog.show()
            }
        }
        page.section("陪伴")
        page.button("摸摸头") { act("pet") }
        page.button("休息一会儿") { act("rest") }
        page.button(if (game.state.optBoolean("sleeping")) "叫醒" else "睡觉") { act("sleep") }
    }
    private fun elementAt(level: Int) = game.catalog.getJSONArray("elements").getJSONObject(level.coerceIn(1,118) - 1)
    private fun detail() {
        page.title("角色详情")
        picker("查看", linkedMapOf("status" to "状态与记录","elements" to "元素周期表"),if (summary) "status" else "elements") { summary = it == "status" }
        if (summary) {
            val lv = game.level
            val element = elementAt(lv)
            val card = group()
            label(card, game.state.optString("name") + "　Lv.$lv",20f,true)
            label(card, element.optString("symbol") + "　" + element.optString("configSuper"))
            val metadata = game.catalog.optJSONObject("levels")
                ?.optJSONObject(if (game.normal) "normal" else "chemistry")?.optJSONObject(lv.toString())
            metadata?.let {
                val description = listOf(it.optString("icon"), it.optString("desc")).filter(String::isNotBlank).joinToString(" ")
                if (description.isNotBlank()) label(card, description)
            }
            label(card, "完成活动 ${game.state.optLong("jobsDone")} 次　　在线 ${game.state.optLong("playtimeMs")/60000} 分钟")
            progress()
            page.section("活动记录")
            val entries = game.state.getJSONArray("log")
            if (entries.length() == 0) page.text("暂无活动记录")
            for (i in 0 until entries.length()) page.text(entries.optString(i))
        } else {
            val style = periodicStyle ?: game.catalog.getJSONObject("periodic")
            val presets = game.catalog.getJSONArray("periodicPresets").rows().toMutableList()
            for (saved in game.catalog.optJSONArray("periodicSchemes")?.rows().orEmpty()) {
                val scheme = saved.optJSONObject("style") ?: continue
                presets.add(JSONObject(scheme.toString()).put("name", saved.optString("name")).put("id", saved.optString("id")))
            }
            val schemeNames = presets.associate { it.optString("id") to it.optString("name") }
            picker("周期表配色", schemeNames, style.optString("id","spdf")) { id ->
                periodicStyle = presets.find { it.optString("id") == id }
            }
            val table = GridLayout(activity).apply { columnCount = 18; rowCount = 10 }
            for (element in game.catalog.getJSONArray("elements").rows()) {
                val pos = element.getJSONArray("pos")
                val n = element.getInt("z").toString()
                val base = if (style.optString("scheme") == "category") "category" else "zone"
                val zone = style.optJSONObject("zoneOverrides")?.optString(n,element.optString(base)) ?: element.optString(base)
                fun tint(single: String, palette: String, fallback: Int): Int {
                    val color = style.optJSONObject(single)?.optString(n)?.takeIf { it.isNotEmpty() }
                        ?: style.optJSONObject(palette)?.optString(zone)
                    return runCatching { Color.parseColor(color) }.getOrDefault(fallback)
                }
                val cell = TextView(activity).apply {
                    gravity = Gravity.CENTER
                    text = "${element.optInt("z")}\n${element.optString("symbol")}"
                    textSize = 14f
                    setTextColor(tint("cellTexts","textColors",Color.rgb(16,20,28)))
                    background = GradientDrawable().apply {
                        cornerRadius = page.dp(6).toFloat()
                        setColor(tint("cellColors","colors",Color.rgb(139,152,173)))
                    }
                    isFocusable = true
                    contentDescription = text.toString() + " " + element.optString("name")
                    setOnClickListener {
                        val metadata = game.catalog.optJSONObject("levels")?.optJSONObject("chemistry")?.optJSONObject(n)
                        AlertDialog.Builder(activity).setTitle(element.getString("symbol") + " · " + element.getString("name"))
                            .setMessage(element.getString("configSuper") + "\n\n" +
                                (metadata?.optString("desc", element.optString("flavor")) ?: element.optString("flavor")))
                            .setPositiveButton("关闭",null).show()
                    }
                }
                table.addView(cell,GridLayout.LayoutParams(GridLayout.spec(pos.getInt(0)-1),GridLayout.spec(pos.getInt(1)-1)).apply {
                    width = page.dp(48); height = page.dp(54); setMargins(page.dp(1),page.dp(1),page.dp(1),page.dp(1))
                })
            }
            page.body.addView(HorizontalScrollView(activity).apply { addView(table) })
        }
    }
    private val statKeys = listOf("satiety","paraffin","electron","mood","oxidation","bond")
}

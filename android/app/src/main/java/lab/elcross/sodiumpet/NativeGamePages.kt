package lab.elcross.sodiumpet

import android.app.AlertDialog
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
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
    /** 商店/背包是否只看收藏 */
    private var favOnly = false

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
            PetChoiceMenu.show(activity, title, options.values.toList(), keys.indexOf(current)) { index ->
                select(keys[index])
                refresh()
            }
        }
    }
    private fun overview() {
        val lv = game.level
        page.title(game.state.optString("name","小钠"))
        val xp = if (lv >= NativeGame.LEVEL_CAP) game.requiredXp(lv) else game.state.optLong("exp") - game.xpAt(lv)
        val header = group()
        label(header, levelText(lv), 20f, true)
        label(header, activity.s(R.string.page_exp) + " $xp / ${game.requiredXp(lv)}　　" + activity.s(R.string.page_money_fmt, game.state.optLong("money")))
        label(header, status(), 14f)
        page.section(activity.s(R.string.page_status))
        progress()
        jobStatus()
        page.button(activity.s(R.string.page_view_detail)) { activity.navigate("detail") }
        val unlocked = game.state.getJSONObject("achievements")
        val list = game.catalog.getJSONArray("achievements").rows()
        page.button(activity.s(R.string.page_achievements_fmt, unlocked.length(), list.size)) {
            val names = list.map { a ->
                val done = unlocked.has(a.getString("id"))
                (if (done) a.optString("icon") else "○") + "  " + a.getString("title") + "\n" + a.optString("desc")
            }
            PetChoiceMenu.show(activity, activity.s(R.string.page_achievements), names)
        }
    }
    private fun status(): String {
        val s = game.stats
        return when {
            game.state.optBoolean("sleeping") -> activity.s(R.string.status_sleeping)
            !game.state.isNull("job") -> activity.s(R.string.status_working_fmt, game.state.getJSONObject("job").getString("name"))
            s.optDouble("electron") < 15 -> if (game.normal) activity.s(R.string.status_tired) else activity.s(R.string.status_tired_chemistry)
            s.optDouble("oxidation") > 75 -> if (game.normal) activity.s(R.string.status_dirty) else activity.s(R.string.status_dirty_chemistry)
            s.optDouble("satiety") < 20 -> activity.s(R.string.status_hungry)
            s.optDouble("mood") > 75 -> activity.s(R.string.status_happy)
            else -> activity.s(R.string.status_fine)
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
        page.section(activity.s(R.string.page_in_progress_fmt, job.optString("name")))
        val timer = page.text("")
        val update = object : Runnable {
            override fun run() {
                if (!timer.isAttachedToWindow) return
                val seconds = ((end - System.currentTimeMillis() + 999) / 1000).coerceAtLeast(0)
                timer.text = activity.s(R.string.page_remaining_fmt, seconds / 60, seconds % 60)
                if (seconds == 0L && game.state.isNull("job")) refresh()
                else timer.postDelayed(this,1000)
            }
        }
        timer.post(update)
        page.button(activity.s(R.string.page_cancel_job)) { act("canceljob") }
    }
    private fun markGiftClaimed(button: Button) {
        // 系统禁用动画会把 elevation 清零。保留底影，让按压时抬起的按钮回到原位。
        button.stateListAnimator = null
        button.elevation = page.dp(2).toFloat()
        button.isEnabled = false
        button.setText(R.string.page_daily_gift_claimed)
        button.setTextColor(page.colors.onVariant)
        if (button.translationZ != 0f) button.animate().translationZ(0f).setDuration(140).start()
    }

    private fun inventory(shop: Boolean) {
        val bag = game.state.getJSONObject("inventory")
        val favorites = game.favoriteItems()
        page.title(if (shop) activity.s(R.string.page_shop) else activity.s(R.string.page_backpack))
        fun balance() = activity.s(R.string.page_money_fmt, game.state.optLong("money"))
        val money = page.text(balance())
        if (shop) {
            val item = game.special()
            page.section(activity.s(R.string.page_daily_deal))
            page.button("${game.itemName(item)}　◆ ${game.discount(item)}") { itemDialog(item, "daily:buy") }
            val gift = page.button(activity.s(R.string.page_daily_gift))
            if (game.state.optString("dailyGiftDay") == game.today()) {
                markGiftClaimed(gift)
            } else gift.setOnClickListener {
                activity.toast(game.action("daily:gift"))
                money.text = balance()
                markGiftClaimed(gift)
            }
        }
        val categories = linkedMapOf("" to activity.s(R.string.page_all))
        for (key in listOf("meal","drink","drug","gear","book","gift")) categories[key] = game.categoryLabel(key)
        val category = if (shop) shopCategory else feedCategory
        picker(activity.s(R.string.page_item_category), categories, category) { if (shop) shopCategory = it else feedCategory = it }
        if (shop) picker(activity.s(R.string.page_effect), linkedMapOf("" to activity.s(R.string.page_all)).apply { statKeys.forEach { put(it,game.statLabel(it)) }; put("exp", activity.s(R.string.page_exp)) },effect) { effect = it }
        page.button(if (favOnly) activity.s(R.string.page_fav_show_all) else activity.s(R.string.page_fav_only_fmt, favorites.size)) {
            favOnly = !favOnly
            refresh()
        }
        val filtered = game.items.filter { item ->
            (shop || bag.optInt(item.getString("id")) > 0) && (category.isEmpty() || category == item.optString("category")) &&
                (!favOnly || item.optString("id") in favorites) &&
                (!shop || effect.isEmpty() || if (effect == "exp") item.optInt("exp") > 0 else item.optJSONObject("effects")?.has(effect) == true)
        }
        page.section(if (shop) activity.s(R.string.page_products_fmt, filtered.size) else activity.s(R.string.page_items_fmt, filtered.size))
        if (filtered.isEmpty()) page.text(when {
            favOnly && favorites.isEmpty() -> activity.s(R.string.page_no_favorite_items)
            shop -> activity.s(R.string.page_no_products)
            else -> activity.s(R.string.page_no_items)
        })
        for (item in filtered) {
            val id = item.getString("id")
            val stock = if (shop) "◆ ${item.optInt("price")}" else "×${bag.optInt(id)}"
            val icon = item.optString("icon").takeUnless { it.startsWith("img:") || it.startsWith("sticker:") }.orEmpty()
            itemRow(item, "$icon  ${game.itemName(item)}　$stock", id in favorites) { itemDialog(item, if (shop) "buy" else "use") }
        }
    }
    /** 物品行：左侧主按钮打开详情，右侧 ☆/★ 一键收藏；长按主按钮也能切换 */
    private fun itemRow(item: JSONObject, label: String, favorite: Boolean, onClick: () -> Unit) {
        // 两个按钮字号不同：默认的基线对齐会把主按钮往下挤，底线超出这一行被裁掉，所以关掉基线对齐
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            isBaselineAligned = false
            gravity = Gravity.CENTER_VERTICAL
            clipChildren = false
        }
        page.body.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = page.dp(10) })
        val main = Button(activity).apply {
            text = label
            isAllCaps = false
            gravity = Gravity.START or Gravity.CENTER_VERTICAL
            minHeight = page.dp(52)
            setPadding(page.dp(16), page.dp(10), page.dp(16), page.dp(10))
            setTextColor(page.colors.onSurface)
            textSize = 15f
            background = RippleDrawable(ColorStateList.valueOf(page.colors.accent and 0x00ffffff or 0x24000000),
                GradientDrawable().apply { setColor(page.colors.surface2); cornerRadius = page.dp(12).toFloat() }, null)
            setOnClickListener { onClick() }
            setOnLongClickListener { toggleFavorite(item); true }
        }
        row.addView(main, LinearLayout.LayoutParams(0, -2, 1f))
        val foreground = if (favorite) page.colors.accent else page.colors.onSurface
        val star = Button(activity).apply {
            text = if (favorite) "★" else "☆"
            isAllCaps = false
            textSize = 18f
            gravity = Gravity.CENTER
            minWidth = 0
            minHeight = page.dp(52)
            setPadding(page.dp(8), page.dp(6), page.dp(8), page.dp(6))
            setTextColor(foreground)
            background = RippleDrawable(ColorStateList.valueOf(foreground and 0x00ffffff or 0x24000000),
                GradientDrawable().apply { setColor(page.colors.surface); cornerRadius = page.dp(12).toFloat() }, null)
            contentDescription = activity.s(if (favorite) R.string.page_fav_remove else R.string.page_fav_add)
            setOnClickListener { toggleFavorite(item) }
        }
        row.addView(star, LinearLayout.LayoutParams(page.dp(48), -2).apply { marginStart = page.dp(8) })
    }
    private fun toggleFavorite(item: JSONObject) {
        val added = game.toggleFavoriteItem(item.getString("id"))
        Toast.makeText(activity, activity.s(if (added) R.string.page_fav_added_fmt else R.string.page_fav_removed_fmt, game.itemName(item)), Toast.LENGTH_SHORT).show()
        refresh()
    }
    private fun itemDialog(item: JSONObject, action: String) {
        val effects = item.optJSONObject("effects") ?: JSONObject()
        val details = effects.keys().asSequence().map { key ->
            val delta = (effects.optDouble(key) * if (item.optBoolean("liked")) 1.2 else 1.0).roundToInt()
            game.statLabel(key) + (if (delta >= 0) " +" else " ") + delta
        }.toList()
        val price = if (action == "daily:buy") game.discount(item) else item.optInt("price")
        val cost = if (action != "use") activity.s(R.string.page_price_block_fmt, price) else ""
        val xp = item.optInt("exp", (item.optInt("price") / 4.0).roundToInt().coerceIn(2,15))
        val text = game.itemDesc(item) + "\n\n" +
            (details + activity.s(R.string.page_exp_bonus_fmt, xp)).joinToString("　") + cost
        val favorite = game.isFavoriteItem(item.getString("id"))
        AlertDialog.Builder(activity).setTitle(game.itemName(item)).setMessage(text)
            .setPositiveButton(if (action == "use") activity.s(R.string.page_use) else activity.s(R.string.page_buy)) { _, _ -> act(action,item.getString("id")) }
            .setNeutralButton(activity.s(if (favorite) R.string.page_fav_remove else R.string.page_fav_add)) { _, _ -> toggleFavorite(item) }
            .setNegativeButton(activity.s(R.string.action_cancel),null).show()
    }
    private fun interactions() {
        page.title(activity.s(R.string.page_interact))
        jobStatus()
        val names = linkedMapOf("work" to activity.s(R.string.page_job_work), "study" to activity.s(R.string.page_job_study), "play" to activity.s(R.string.page_job_play))
        picker(activity.s(R.string.page_job_type),names,kind) { kind = it }
        for (job in game.jobs.filter { it.optString("kind") == kind }) {
            val requirement = job.optInt("level",1)
            val info = if (game.level < requirement) activity.s(R.string.page_unlock_fmt, requirement) else activity.s(R.string.page_minutes_fmt, job.optInt("minutes"))
            page.button("${game.itemName(job)}　$info") {
                val mult = (game.level / requirement.coerceAtLeast(1)).coerceIn(1,10)
                val title = game.itemName(job)
                if (game.level < requirement || !game.state.isNull("job")) {
                    val reason = if (game.level < requirement) activity.s(R.string.page_need_level_fmt, requirement) else activity.s(R.string.page_job_busy)
                    AlertDialog.Builder(activity).setTitle(title).setMessage(game.itemDesc(job) + "\n\n" + reason)
                        .setNegativeButton(activity.s(R.string.action_close), null).show()
                    return@button
                }
                val factor = minOf(2.0, 1.0 + game.level / 5 * 0.05)
                fun rewards(m: Int) = activity.s(R.string.page_rewards_fmt, (job.optInt("coin") * m * factor).roundToInt(), (job.optInt("exp") * m * factor).roundToInt())
                val startLabel = activity.s(R.string.page_start_fmt, names[kind].orEmpty())
                fun start(multiplier: Int) = act("work", JSONObject().put("id", job.getString("id")).put("mult", multiplier).toString())
                if (mult > 1) {
                    val choices = (1..mult).map { "×$it　" + rewards(it) }
                    PetChoiceMenu.show(activity, title, choices, selected = 0, confirmLabel = startLabel) { index ->
                        start(index + 1)
                    }
                } else {
                    AlertDialog.Builder(activity).setTitle(title).setMessage(game.itemDesc(job) + "\n\n" + rewards(1))
                        .setNegativeButton(activity.s(R.string.action_close), null)
                        .setPositiveButton(startLabel) { _, _ -> start(1) }.show()
                }
            }
        }
        page.section(activity.s(R.string.page_companion))
        page.button(activity.s(R.string.page_pet_head)) { act("pet") }
        page.button(activity.s(R.string.page_rest)) { act("rest") }
        page.button(if (game.state.optBoolean("sleeping")) activity.s(R.string.page_wake) else activity.s(R.string.page_sleep)) { act("sleep") }
    }
    private fun elementAt(level: Int) = game.catalog.getJSONArray("elements").getJSONObject((level.coerceAtLeast(1) - 1) % 118)
    /** 等级标题：普通模式只显示 Lv；化学模式 ≤118 级显示「Mg · 镁」，更高等级按段显示元素符号（如 Lv.119 → Og · H，Lv.354 → Og · Og · Og） */
    private fun levelText(lv: Int): String {
        if (game.normal) return "Lv.$lv"
        val blocks = game.chemLevelBlocks(lv)
        val symbols = blocks.joinToString(" · ") { elementAt(it).optString("symbol") }
        return if (blocks.size == 1) "Lv.$lv　$symbols · " + elementAt(blocks[0]).optString("name") else "Lv.$lv　$symbols"
    }
    private fun detail() {
        page.title(activity.s(R.string.page_detail_title))
        picker(activity.s(R.string.page_view), linkedMapOf("status" to activity.s(R.string.page_status_records),"elements" to activity.s(R.string.page_elements)),if (summary) "status" else "elements") { summary = it == "status" }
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
            label(card, activity.s(R.string.page_jobs_done_fmt, game.state.optLong("jobsDone"), game.state.optLong("playtimeMs") / 60000))
            progress()
            page.section(activity.s(R.string.page_activity_log))
            val entries = game.state.getJSONArray("log")
            if (entries.length() == 0) page.text(activity.s(R.string.page_no_activity))
            for (i in 0 until entries.length()) page.text(entries.optString(i))
        } else {
            val style = periodicStyle ?: game.catalog.getJSONObject("periodic")
            val presets = game.catalog.getJSONArray("periodicPresets").rows().toMutableList()
            for (saved in game.catalog.optJSONArray("periodicSchemes")?.rows().orEmpty()) {
                val scheme = saved.optJSONObject("style") ?: continue
                presets.add(JSONObject(scheme.toString()).put("name", saved.optString("name")).put("id", saved.optString("id")))
            }
            val schemeNames = presets.associate { it.optString("id") to it.optString("name") }
            picker(activity.s(R.string.page_palette), schemeNames, style.optString("id","spdf")) { id ->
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
                            .setPositiveButton(activity.s(R.string.action_close),null).show()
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

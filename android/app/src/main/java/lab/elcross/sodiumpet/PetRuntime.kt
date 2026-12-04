package lab.elcross.sodiumpet

import android.app.Activity
import android.webkit.WebView
import org.json.JSONObject
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/** 引擎 WebView（跑状态/对话/事件逻辑）与 UI WebView 之间的中转站。 */
object PetRuntime {
    @Volatile
    var engine: WebView? = null

    @Volatile
    var service: OverlayService? = null

    /** 最近一次原生文件选择请求的 id（选择器 Activity 回来后据此回填） */
    @Volatile
    var pendingPick: String? = null

    private val foregroundScreens = mutableSetOf<Activity>()

    @Suppress("DEPRECATION")
    fun hasScreenOn(displayId: Int): Boolean =
        foregroundScreens.any { it.windowManager.defaultDisplay.displayId == displayId }

    fun screenVisible(activity: Activity, visible: Boolean) {
        if (visible) foregroundScreens.add(activity) else foregroundScreens.remove(activity)
        service?.refreshVisibility()
    }

    private val uiWebViews = Collections.synchronizedList(mutableListOf<WebView>())
    private val relayOrigins = ConcurrentHashMap<String, WebView>()
    private val httpConnections = ConcurrentHashMap<String, HttpBridge>()

    fun attachEngine(view: WebView) {
        engine = view
    }

    fun attachUi(view: WebView) {
        if (!uiWebViews.contains(view)) uiWebViews.add(view)
    }

    fun detach(view: WebView) {
        uiWebViews.remove(view)
        if (engine === view) engine = null
    }

    private fun evalJs(view: WebView?, script: String) {
        if (view == null) return
        view.post {
            try {
                view.evaluateJavascript(script, null)
            } catch (_: Exception) {
            }
        }
    }

    private fun jsCall(fn: String, vararg args: String): String {
        return "try{window.$fn(${args.joinToString(",")})}catch(e){console.warn(e)}"
    }

    fun relay(from: WebView, id: String, channel: String, argsJson: String) {
        relayOrigins[id] = from
        evalJs(engine, jsCall("__androidEngineRequest", JSONObject.quote(id), JSONObject.quote(channel), JSONObject.quote(argsJson)))
    }

    fun engineReply(id: String, resultJson: String) {
        val origin = relayOrigins.remove(id) ?: return
        evalJs(origin, jsCall("__androidBridgeResolve", JSONObject.quote(id), JSONObject.quote(resultJson)))
    }

    fun broadcast(type: String, payloadJson: String) {
        if (type == "config") {
            val svc = PetRuntime.service
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                try {
                    svc?.onEngineConfig(payloadJson)
                } catch (err: Exception) {
                    android.util.Log.w("PetRuntime", "config sync failed", err)
                }
            }
        }
        val script = jsCall("__androidBridgeEvent", JSONObject.quote(type), JSONObject.quote(payloadJson))
        synchronized(uiWebViews) {
            for (w in uiWebViews.toList()) evalJs(w, script)
        }
    }

    fun pickResult(id: String, json: String) {
        evalJs(engine, jsCall("__androidPickResult", JSONObject.quote(id), JSONObject.quote(json)))
    }

    /** 系统深浅色变化：让所有页面重新解析一次主题 */
    fun refreshTheme() {
        val js = "try{window.__androidThemeRefresh&&window.__androidThemeRefresh()}catch(e){}"
        evalJs(engine, js)
        synchronized(uiWebViews) {
            for (w in uiWebViews.toList()) evalJs(w, js)
        }
    }

    fun httpChunk(id: String, text: String) {
        evalJs(engine, jsCall("__androidHttpChunk", JSONObject.quote(id), JSONObject.quote(text)))
    }

    fun httpDone(id: String) {
        httpConnections.remove(id)
        evalJs(engine, jsCall("__androidHttpDone", JSONObject.quote(id)))
    }

    fun httpError(id: String, message: String) {
        httpConnections.remove(id)
        evalJs(engine, jsCall("__androidHttpError", JSONObject.quote(id), JSONObject.quote(message)))
    }

    fun registerHttp(id: String, bridge: HttpBridge) {
        httpConnections[id] = bridge
    }

    fun abortHttp(id: String) {
        httpConnections.remove(id)?.abort()
    }
}

/** 原生 HTTP 流式请求（WebView 里没有 Node 的 fetch 流，只能借助 OkHttp/HttpURLConnection）。 */
class HttpBridge(private val id: String, private val url: String, private val headersJson: String, private val body: String) {
    @Volatile
    private var canceled = false
    private var conn: java.net.HttpURLConnection? = null
    private var thread: Thread? = null

    fun start() {
        PetRuntime.registerHttp(id, this)
        thread = Thread {
            try {
                val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                this.conn = conn
                conn.requestMethod = "POST"
                conn.connectTimeout = 20_000
                conn.readTimeout = 90_000
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.setRequestProperty("Accept", "text/event-stream")
                val headers = JSONObject(headersJson)
                for (key in headers.keys()) conn.setRequestProperty(key, headers.optString(key))
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                val code = conn.responseCode
                if (code !in 200..299) {
                    val err = runCatching { conn.errorStream?.readBytes()?.toString(Charsets.UTF_8) }.getOrNull() ?: ""
                    PetRuntime.httpError(id, "HTTP $code ${err.take(200)}")
                    return@Thread
                }
                conn.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                    val buf = CharArray(2048)
                    while (!canceled) {
                        val n = reader.read(buf)
                        if (n <= 0) break
                        PetRuntime.httpChunk(id, String(buf, 0, n))
                    }
                }
                if (!canceled) PetRuntime.httpDone(id)
            } catch (e: Exception) {
                if (!canceled) PetRuntime.httpError(id, e.message ?: "网络错误")
            } finally {
                runCatching { conn?.disconnect() }
            }
        }.apply { isDaemon = true; name = "pet-http-$id" }
        thread?.start()
    }

    fun abort() {
        canceled = true
        runCatching { conn?.disconnect() }
        runCatching { thread?.interrupt() }
    }
}

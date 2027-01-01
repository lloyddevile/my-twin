package id.mytwin.launcher

import android.app.*
import android.content.Intent
import android.os.Build
import java.net.*
import kotlinx.coroutines.*
import org.json.JSONObject

const val HOST = "https://mytwin.niskalastudio.my.id"
object Api {
    @Volatile var session = ""
    fun connect(path: String) = (URL("$HOST/api/$path").openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 10000
        readTimeout = 40000
        useCaches = false
        setRequestProperty("Origin", HOST)
        if (session.isNotEmpty()) setRequestProperty("Cookie", session)
    }
    suspend fun post(path: String, body: JSONObject) = withContext(Dispatchers.IO) {
        val c = connect(path)
        try {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = c.responseCode
            if (code == 401 && path != "login") session = ""
            val stream = if (code == 200) c.inputStream else c.errorStream
            val json = JSONObject(stream.bufferedReader().use { it.readText() })
            if (code != 200) throw IllegalStateException(json.optString("error","Permintaan gagal"))
            if (path == "login") {
                val cookie = c.getHeaderField("Set-Cookie")?.substringBefore(';')
                check(cookie != null && cookie.startsWith("__Host-mytwin=")) { "Sesi tidak tersedia" }
                session = cookie
            }
            json.optJSONObject("result") ?: json
        } finally { c.disconnect() }
    }
    suspend fun command(name: String, args: JSONObject = JSONObject()) =
        post("command", JSONObject().put("command", name).put("args", args))
    suspend fun assistant(op: String, data: JSONObject = JSONObject()) =
        command("assistant", JSONObject().put("op",op).put("data",data))
}

class Alerts : Service() {
    companion object { val running = androidx.compose.runtime.mutableStateOf(false) }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var connection: HttpURLConnection? = null
    private val manager by lazy { getSystemService(NotificationManager::class.java) }
    override fun onBind(intent: Intent?) = null
    private fun notice(channel: String, text: String): Notification {
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java)
            .setAction("inbox"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, channel) else Notification.Builder(this)
        return b.setSmallIcon(android.R.drawable.stat_notify_chat).setContentTitle("MyTwin")
            .setContentText(text).setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOngoing(channel == "live").setAutoCancel(channel != "live").build()
    }
    override fun onCreate() {
        super.onCreate()
        running.value = true
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel("live","Koneksi",NotificationManager.IMPORTANCE_LOW))
            manager.createNotificationChannel(NotificationChannel("alerts","Pesan penting dan agenda",NotificationManager.IMPORTANCE_HIGH))
        }
        startForeground(10, notice("live","Menghubungkan notifikasi…"))
        scope.launch {
            val sid = Api.session
            var retry = 2000L
            while (isActive && sid.isNotBlank() && sid == Api.session) {
                try {
                    val c = Api.connect("android/events")
                    connection = c
                    if (c.responseCode == 401) break
                    check(c.responseCode == 200 && c.contentType.startsWith("text/event-stream"))
                    manager.notify(10, notice("live","Notifikasi aktif selama sesi masuk"))
                    retry = 2000L
                    c.inputStream.bufferedReader().use { reader ->
                        while (isActive && sid == Api.session) {
                            val line = reader.readLine() ?: break
                            if (line.startsWith("data: ") && isActive && sid == Api.session) {
                                val event = JSONObject(line.drop(6))
                                val text = if (event.optString("kind") == "important") "Ada pesan penting." else "Ada pengingat agenda."
                                manager.notify(event.getString("tag"), 11, notice("alerts",text))
                            }
                        }
                    }
                } catch (_: Exception) {
                    if (isActive) manager.notify(10, notice("live","Mencoba menyambung kembali…"))
                } finally { connection?.disconnect() }
                delay(retry)
                retry = (retry * 2).coerceAtMost(60000)
            }
            if (isActive) stopSelf()
        }
    }
    override fun onStartCommand(intent: Intent?, flags: Int, id: Int) = START_NOT_STICKY
    override fun onDestroy() {
        running.value = false
        scope.cancel()
        val old = connection
        Thread { old?.disconnect() }.start()
        super.onDestroy()
    }
}

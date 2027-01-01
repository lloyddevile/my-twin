package id.mytwin.launcher

import android.app.NotificationManager
import android.content.Intent
import android.net.Uri
import android.os.*
import androidx.activity.*
import androidx.activity.compose.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*
import org.json.JSONObject

private val modes = linkedMapOf("available" to "Tersedia", "busy" to "Sibuk", "smart" to "Otomatis",
    "gaming" to "Gaming", "class" to "Kuliah", "coding" to "Coding", "meeting" to "Rapat",
    "travel" to "Perjalanan", "focus" to "Fokus", "sleep" to "Tidur")
private val pages = listOf("Beranda","Inbox","Brain","Profil")
private val icons = listOf(Icons.Default.Home, Icons.Default.Email, Icons.Default.Star, Icons.Default.Person)
private val lime = Color(0xffd7ff56)
private val ink = Color(0xff1c1924)
private fun JSONObject.rows(key:String) = optJSONArray(key)?.let { a ->
    List(a.length()) { a.getJSONObject(it) }
} ?: emptyList()
private fun JSONObject.str(key:String) = if (isNull(key)) "" else optString(key)

class MainActivity : ComponentActivity() {
    private var page by mutableIntStateOf(0)
    private var panelActive by mutableStateOf(false)
    override fun onStart() { super.onStart(); panelActive = true }
    override fun onStop() { panelActive = false; super.onStop() }
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        if (intent.action == "inbox") page = 1
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (intent.action == "inbox") page = 1
        setContent {
            val prefs = remember { getSharedPreferences("ui",0) }
            var theme by remember { mutableIntStateOf(prefs.getInt("theme",0)) }
            val dark = theme == 2 || theme == 0 && isSystemInDarkTheme()
            val colors = if (dark) darkColorScheme(primary=lime,onPrimary=ink,background=Color(0xff141219),
                surface=Color(0xff211e29),surfaceVariant=Color(0xff302b3c), secondaryContainer=Color(0xff524168))
                else lightColorScheme(primary=Color(0xff6637ad),background=Color(0xfff4f2f8),
                    surface=Color.White,surfaceVariant=Color(0xffeee9f6),secondaryContainer=Color(0xffe5d7ff))
            MaterialTheme(colorScheme=colors) {
                Panel(theme) { theme=it; prefs.edit().putInt("theme",it).apply() }
            }
        }
    }

    @Composable fun Panel(theme: Int, changeTheme:(Int)->Unit) {
        var signed by remember { mutableStateOf(Api.session.isNotBlank()) }
        var state by remember { mutableStateOf(JSONObject()) }
        var brain by remember { mutableStateOf(JSONObject()) }
        var error by remember { mutableStateOf("") }
        var pending by remember { mutableStateOf(false) }
        var alerts by Alerts.running
        val scope = rememberCoroutineScope()
        val service = remember { Intent(this,Alerts::class.java) }
        fun startAlerts() {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(service) else startService(service)
            alerts=true
        }
        val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
            if (it) startAlerts() else error="Izin notifikasi belum diberikan."
        }
        fun clear() {
            stopService(service)
            getSystemService(NotificationManager::class.java).cancelAll()
            alerts=false; signed=false; Api.session=""; state=JSONObject(); brain=JSONObject(); page=0
        }
        fun runAction(block:suspend ()->Unit) {
            if (pending) return
            pending=true; error=""
            scope.launch {
                try { block() }
                catch (e:Exception) {
                    if (e is CancellationException) throw e
                    if (Api.session.isBlank() && signed) clear()
                    error= if(e is IllegalStateException) e.message ?: "Gagal" else "Koneksi bermasalah. Coba lagi."
                } finally { pending=false }
            }
        }
        var offline by remember { mutableStateOf(false) }
        LaunchedEffect(signed,page,pending,panelActive) {
            if (!signed || pending || !panelActive) return@LaunchedEffect
            while (isActive) {
                try {
                    state=Api.command("whatsapp_status")
                    if (page==2) brain=Api.assistant("brain")
                    offline=false
                } catch(e:Exception) {
                    if(e is CancellationException) throw e
                    if(Api.session.isBlank()) { clear(); error="Sesi berakhir. Masuk lagi."; break }
                    offline=true
                }
                delay(if (offline) 10000 else 5000)
            }
        }
        val a=state.optJSONObject("assistant") ?: JSONObject()
        val contacts=state.rows("contacts")
        val messages=state.rows("messages")
        fun data()=JSONObject().put("version",a.str("version"))
        val drawer=rememberDrawerState(DrawerValue.Closed)
        BackHandler(signed && page!=0 && drawer.isClosed) { page=0 }
        ModalNavigationDrawer(drawerState=drawer, gesturesEnabled=signed, drawerContent={
            ModalDrawerSheet {
                Text("MyTwin",Modifier.padding(24.dp),fontWeight=FontWeight.Black,fontSize=28.sp)
                pages.forEachIndexed { i,title ->
                    NavigationDrawerItem({Text(title)},page==i,{page=i;scope.launch { drawer.close() }},
                        icon={ Icon(icons[i],null) })
                }
                HorizontalDivider(Modifier.padding(16.dp))
                TextButton(onClick={startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(HOST)))}) {
                    Text("Buka fitur lengkap di browser")
                }
            }
        }) {
            Scaffold(bottomBar={
                if(signed) NavigationBar(containerColor=MaterialTheme.colorScheme.surface) {
                    pages.forEachIndexed { i,title ->
                        NavigationBarItem(page==i,{page=i},{Icon(icons[i],null)}, label={Text(title)})
                    }
                }
            }) { inset ->
                Column(Modifier.fillMaxSize().padding(inset).imePadding().padding(horizontal=18.dp)) {
                    if(signed) Row(Modifier.fillMaxWidth().height(62.dp),verticalAlignment=Alignment.CenterVertically) {
                        IconButton({scope.launch { drawer.open() }}) { Icon(Icons.Default.Menu,"Menu") }
                        Text(if(page==0)"MyTwin" else pages[page],Modifier.weight(1f),fontWeight=FontWeight.Black,fontSize=23.sp)
                        Text(if(offline)"Offline" else if(state.str("connection")=="open") "● WA aktif" else "WA belum aktif",
                            color=MaterialTheme.colorScheme.primary,fontSize=13.sp)
                    }
                    if(pending) LinearProgressIndicator(Modifier.fillMaxWidth())
                    if(error.isNotBlank()) Text(error, color=MaterialTheme.colorScheme.error)
                    if(offline && signed) Text("Data terakhir • mencoba menyambung kembali")
                    key(page,signed) {
                        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical=12.dp),
                            verticalArrangement=Arrangement.spacedBy(14.dp)) {
                            if(!signed) {
                                var password by remember { mutableStateOf("") }
                                Spacer(Modifier.height(70.dp))
                                Hero("MyTwin","Asisten pribadimu","Masuk untuk mengelola WhatsApp dan balasan otomatis.")
                                BoxCard {
                                    Text("Selamat datang",fontSize=22.sp,fontWeight=FontWeight.Bold)
                                    OutlinedTextField(password,{password=it},Modifier.fillMaxWidth(),singleLine=true,
                                        label={Text("Password")},visualTransformation=PasswordVisualTransformation())
                                    Button({runAction {
                                        Api.post("login",JSONObject().put("password",password))
                                        password=""; signed=true
                                    }},Modifier.fillMaxWidth(),enabled=password.isNotBlank()&&!pending){Text("Masuk")}
                                }
                            } else when(page) {
                                0 -> {
                                    Hero(if(a.optBoolean("armed"))"Balasan otomatis aktif" else "Kendali manual",
                                        modes[a.str("mode")] ?: "Menghubungkan…",
                                        a.str("why").ifBlank { "Pilih mode sesuai kegiatanmu." })
                                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                        listOf("Kontak" to contacts.size,"Antrean" to a.optInt("queued",0),
                                            "Penting" to messages.count{it.optBoolean("important")}).forEach { (title,n) ->
                                            Surface(Modifier.weight(1f),shape=RoundedCornerShape(18.dp)) {
                                                Column(Modifier.padding(12.dp)) {Text(title,fontSize=13.sp);Text("$n",fontWeight=FontWeight.Bold,fontSize=24.sp)}
                                            }
                                        }
                                    }
                                    Heading("Mode asisten")
                                    modes.entries.chunked(2).forEach { pair ->
                                        Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                                            pair.forEach { (id,name) ->
                                                FilterChip(a.str("base")==id,{runAction {
                                                    Api.assistant("mode",data().put("mode",id))
                                                }},{ Text(name) },Modifier.weight(1f).height(48.dp),
                                                    enabled=!pending&&!offline&&a.has("version"))
                                            }
                                        }
                                    }
                                    if(a.str("notice").isNotBlank()) BoxCard {Text(a.str("notice"))}
                                }
                                1 -> {
                                    var query by rememberSaveable { mutableStateOf("") }
                                    OutlinedTextField(query,{query=it},Modifier.fillMaxWidth(),label={Text("Cari kontak atau pesan")},singleLine=true)
                                    val names=contacts.associate { it.str("number") to it.str("name") }
                                    val filtered=messages.filter { (it.str("text")+it.str("number")+names[it.str("number")]).contains(query,true) }
                                    if(filtered.isEmpty()) Text("Belum ada pesan yang cocok.")
                                    filtered.forEach { msg ->
                                        val num=msg.str("number")
                                        val manual=contacts.find{it.str("number")==num}?.optBoolean("manual") == true
                                        BoxCard {
                                            Heading(names[num].orEmpty().ifBlank { "+$num" })
                                            Text(msg.str("text"))
                                            if(msg.str("reply").isNotBlank()) Surface(shape=RoundedCornerShape(16.dp),color=MaterialTheme.colorScheme.secondaryContainer){
                                                Text(msg.str("reply"),Modifier.padding(14.dp))
                                            }
                                            Text(msg.str("reason"),fontSize=13.sp)
                                            TextButton({runAction { Api.assistant("pause",data().put("number",num).put("paused",!manual)) }},enabled=!pending&&!offline){
                                                Text(if(manual)"Lanjutkan AI" else "Ambil alih chat")
                                            }
                                        }
                                    }
                                }
                                2 -> {
                                    Heading("Pengetahuan saya")
                                    Text("Fakta baru disimpan privat sampai kamu memberi akses ke kontak.")
                                    var fact by remember { mutableStateOf("") }
                                    OutlinedTextField(fact,{fact=it.take(500)},Modifier.fillMaxWidth(),label={Text("Fakta atau kebiasaan baru")})
                                    Button({runAction {
                                        val f=JSONObject().put("text",fact.trim()).put("category","Identitas").put("type","Tetap")
                                            .put("scope",org.json.JSONArray()).put("status","Aktif").put("expiry",0)
                                        Api.assistant("fact",data().put("fact",f)); fact=""
                                    }},enabled=fact.isNotBlank()&&!pending&&!offline){Text("Simpan privat")}
                                    brain.rows("facts").forEach { f -> BoxCard {
                                        Text(f.str("category")+" · "+f.str("status"),color=MaterialTheme.colorScheme.primary)
                                        Text(f.str("text"))
                                    } }
                                }
                                3 -> {
                                    Heading("Tampilan")
                                    Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){
                                        listOf("Sistem","Terang","Gelap").forEachIndexed { i,label ->
                                            FilterChip(i==theme,{changeTheme(i)},{Text(label)})
                                        }
                                    }
                                    BoxCard {
                                        Heading("Notifikasi langsung")
                                        Text("Pesan penting dan agenda selama sesi aktif. Perlu koneksi tetap dan izin notifikasi.")
                                        Switch(alerts,{enabled ->
                                            if(!enabled){ stopService(service); alerts=false }
                                            else if(Build.VERSION.SDK_INT>=33) permission.launch("android.permission.POST_NOTIFICATIONS")
                                            else startAlerts()
                                        })
                                    }
                                    if(state.str("connection")!="open") {
                                        var account by remember { mutableStateOf("") }
                                        BoxCard {
                                            Heading("Tautkan akun WhatsApp")
                                            OutlinedTextField(account,{account=it.filter(Char::isDigit).take(15)},Modifier.fillMaxWidth(),label={Text("Nomor akun saya")})
                                            Button({runAction {Api.command("whatsapp_pair",JSONObject().put("account",account))}},
                                                enabled=account.length>=8&&!pending&&!offline&&state.str("connection") in listOf("idle","loggedOut","error")){
                                                Text("Minta kode pairing")
                                            }
                                            if(state.str("pairingCode").isNotBlank()) Heading(state.str("pairingCode"))
                                        }
                                    }
                                    Heading("Kontak yang dibalas AI")
                                    var number by remember { mutableStateOf("") }
                                    OutlinedTextField(number,{number=it.filter(Char::isDigit).take(15)},Modifier.fillMaxWidth(),label={Text("Nomor kontak, contoh 628…")})
                                    Button({runAction {Api.command("whatsapp_add_contact",JSONObject().put("number",number));number=""}},enabled=number.length>=8&&!pending&&!offline){Text("Tambah kontak")}
                                    contacts.forEach { c -> BoxCard {
                                        Heading(c.str("name").ifBlank { "+"+c.str("number") })
                                        Text(c.str("relationship")+" · "+if(c.optBoolean("manual"))"Manual" else "Mengikuti mode")
                                    } }
                                    OutlinedButton({runAction {try {Api.post("logout",JSONObject())} finally {clear()} }},Modifier.fillMaxWidth()){Text("Keluar")}
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
@Composable private fun Heading(title:String) { Text(title,fontWeight=FontWeight.Bold,fontSize=18.sp) }
@Composable private fun BoxCard(content:@Composable ColumnScope.()->Unit) {
    Surface(Modifier.fillMaxWidth(),shape=RoundedCornerShape(22.dp)) {
        Column(Modifier.padding(18.dp),verticalArrangement=Arrangement.spacedBy(10.dp),content=content)
    }
}
@Composable private fun Hero(label:String,title:String,description:String) {
    Surface(Modifier.fillMaxWidth(),shape=RoundedCornerShape(26.dp),color=ink,contentColor=Color.White) {
        Column(Modifier.padding(24.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("✦  "+label,color=lime,fontWeight=FontWeight.Bold)
            Text(title,fontWeight=FontWeight.Black,fontSize=32.sp,lineHeight=38.sp)
            Text(description,color=Color(0xffded5ee))
        }
    }
}

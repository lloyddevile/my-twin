package id.mytwin.launcher

import android.app.*
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.*
import android.view.*
import android.webkit.*
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import java.io.ByteArrayInputStream

class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var error: LinearLayout
    private var inbox = false
    private val service get() = Intent(this,Alerts::class.java)
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        if(it) startAlerts() else Toast.makeText(this,"Izin notifikasi belum diberikan",Toast.LENGTH_SHORT).show()
    }
    private fun trusted(uri:Uri) = uri.scheme == "https" && uri.authority == Uri.parse(HOST).authority
    private fun startAlerts() {
        val session = CookieManager.getInstance().getCookie(HOST + "/")?.split(";")
            ?.map { it.trim() }?.firstOrNull { it.startsWith("__Host-mytwin=") } ?: return
        Api.session = session
        if(Build.VERSION.SDK_INT >= 26) startForegroundService(service) else startService(service)
        web.postDelayed({ updateSwitch() },650)
    }
    private fun stopAlerts() {
        Api.session = ""
        stopService(service)
        getSystemService(NotificationManager::class.java).cancelAll()
        web.postDelayed({ updateSwitch() },350)
    }
    private fun updateSwitch() {
        val label = if(Alerts.running.get()) "Matikan notifikasi Android" else "Aktifkan notifikasi Android"
        web.evaluateJavascript("document.getElementById('native-alerts')?.replaceChildren('$label')",null)
    }
    private fun showInbox() {
        web.evaluateJavascript("if(typeof openPage==='function')openPage('live')",null)
    }
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        if(intent.action=="inbox") showInbox()
    }
    private fun failed() {
        web.visibility=View.GONE
        error.visibility=View.VISIBLE
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        inbox=intent.action=="inbox"
        val root=FrameLayout(this)
        root.setBackgroundColor(Color.rgb(22,27,42))
        root.setOnApplyWindowInsetsListener { v,i ->
            v.setPadding(i.systemWindowInsetLeft,i.systemWindowInsetTop,i.systemWindowInsetRight,i.systemWindowInsetBottom)
            i
        }
        web=WebView(this)
        root.addView(web)
        error=LinearLayout(this).apply {
            gravity=Gravity.CENTER
            orientation=LinearLayout.VERTICAL
            visibility=View.GONE
            addView(TextView(context).apply {
                setTextColor(Color.WHITE)
                textSize=18f
                text="MyTwin belum terhubung\nPeriksa koneksi internet.\n"
            })
            addView(Button(context).apply {
                text="Coba lagi"
                setOnClickListener { this@MainActivity.error.visibility=View.GONE; web.visibility=View.VISIBLE; web.loadUrl(HOST+"/") }
            })
        }
        root.addView(error)
        setContentView(root)
        web.settings.apply {
            allowFileAccess=false
            allowContentAccess=false
            mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode=WebSettings.LOAD_NO_CACHE
            domStorageEnabled=true
            javaScriptEnabled=true
            userAgentString += " MyTwinAndroid/3"
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false)
        web.webChromeClient=WebChromeClient()
        web.webViewClient=object:WebViewClient(){
            override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest):Boolean {
                if(!trusted(r.url)) return true
                if(r.url.path=="/android-notifications"){
                    if(r.isForMainFrame && r.hasGesture()){
                        if(Alerts.running.get()) stopAlerts()
                        else if(Build.VERSION.SDK_INT>=33) permission.launch("android.permission.POST_NOTIFICATIONS")
                        else startAlerts()
                    }
                    return true
                }
                return false
            }
            override fun shouldInterceptRequest(v:WebView,r:WebResourceRequest):WebResourceResponse? =
                if(trusted(r.url)) null else WebResourceResponse("text/plain","UTF-8",ByteArrayInputStream(byteArrayOf()))
            override fun onReceivedError(v:WebView,r:WebResourceRequest,e:WebResourceError){ if(r.isForMainFrame) failed() }
            override fun onReceivedHttpError(v:WebView,r:WebResourceRequest,e:WebResourceResponse){ if(r.isForMainFrame && e.statusCode>=500) failed() }
            override fun onPageFinished(v:WebView,url:String) {
                if(!trusted(Uri.parse(url))) return
                v.evaluateJavascript("!!document.getElementById('login')") {
                    if(it=="true") stopAlerts()
                    else { updateSwitch(); if(inbox){inbox=false;showInbox()} }
                }
            }
        }
        onBackPressedDispatcher.addCallback(this) {
            web.evaluateJavascript("(function(){const d=document.querySelector('dialog[open]');if(d){d.close();return true}if(document.getElementById('home')?.hidden){openPage('home');return true}return false})()"){
                if(it!="true") finish()
            }
        }
        web.loadUrl(HOST+"/")
    }
    override fun onDestroy(){
        (web.parent as ViewGroup).removeView(web)
        web.destroy()
        super.onDestroy()
    }
}

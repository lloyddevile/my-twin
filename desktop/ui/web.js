(() => {
  const login = document.getElementById('login')
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
  async function post(route, body) {
    const response = await fetch('/api/' + route, {
      method:'POST', headers:{'Content-Type':'application/json'}, credentials:'same-origin',
      cache:'no-store', body:JSON.stringify(body), signal:AbortSignal.timeout(30000)
    })
    if (response.status === 401 && !login) location.replace(location.hash==='#inbox'?'/#inbox':'/')
    const data = await response.json()
    if (!response.ok) throw Error(data.error || 'Server tidak tersedia.')
    return data.result
  }
  if (login) {
    const setup = login.dataset.setup === 'true'
    const password = document.getElementById('password')
    const confirm = document.getElementById('confirm-password')
    document.getElementById('show-password').onchange = event => {
      password.type = confirm.type = event.target.checked ? 'text' : 'password'
    }
    if (setup) {
      login.querySelector('p').textContent = 'Buat password pribadi minimal 12 karakter untuk masuk di HP dan laptop.'
      login.querySelector('button').textContent = 'Buat password dan masuk'
      password.autocomplete = 'new-password'
      password.minLength = 12
      confirm.parentElement.hidden = false
      confirm.required = true
    }
    login.onsubmit = async event => {
      event.preventDefault()
      const button = login.querySelector('button')
      button.disabled = true
      try {
        if (setup && password.value !== confirm.value) throw Error('Kedua password belum sama.')
        await post(setup ? 'setup' : 'login', {password:password.value})
        location.replace(location.hash==='#inbox'?'/#inbox':'/')
      } catch (error) {
        document.getElementById('login-error').textContent = error.message
        button.disabled = false
      }
    }
    return
  }
  const exit = document.createElement('button')
  const change = document.createElement('form')
  change.innerHTML = '<h3>Ganti password</h3>' +
    '<label>Password sekarang<input type="password" autocomplete="current-password" required maxlength="256"></label>' +
    '<label>Password baru<input type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label>' +
    '<label>Ulangi password baru<input type="password" autocomplete="new-password" required maxlength="256"></label>' +
    '<button class="primary">Ganti password dan keluarkan perangkat lain</button>'
  document.getElementById('preferences').append(change)
  change.onsubmit = async event => {
    event.preventDefault()
    const [old, next, confirm] = change.querySelectorAll('input')
    if (next.value !== confirm.value) return toast('Kedua password baru belum sama.')
    const button = change.querySelector('button')
    button.disabled = true
    try {
      await post('password', {password:old.value, next:next.value})
      change.reset()
      toast('Password diganti. Sesi perangkat lain sudah berakhir.')
    } catch (error) { toast(error.message) }
    finally { button.disabled = false }
  }
  exit.textContent = 'Keluar'
  exit.id = 'logout'
  exit.title = 'Keluar dari browser ini. Asisten tetap berjalan di server.'
  exit.onclick = async () => {
    try {
      await post('logout', {})
      location.replace('/')
    } catch { exit.textContent = 'Coba keluar lagi' }
  }
  document.querySelector('#page-menu').append(exit)
  document.querySelector('#history .hint').textContent = 'Riwayat yang diizinkan tersimpan di SQLite pada server hingga masa simpan berakhir.'
  document.querySelector('#modes [name=schedule]').parentElement.lastChild.textContent = ' Jadwalkan tidur setiap hari (zona pemilik)'
  document.querySelector('[name=notify]').parentElement.lastChild.textContent = ' Izinkan peringatan generik untuk kontak ini, termasuk Web Push jika aktif'
  const notifications = document.querySelector('[name=notify]')
  const native = navigator.userAgent.includes('MyTwinAndroid/3')
  document.getElementById('native-alerts').hidden = !native
  const permit = document.createElement('button')
  permit.type = 'button'
  permit.className = 'inline-action'
  permit.textContent = 'Izinkan notifikasi di browser ini'
  permit.hidden = native || window.Notification?.permission === 'granted'
  permit.onclick = async () => {
    permit.hidden = !!window.Notification && await Notification.requestPermission() === 'granted'
    toast(permit.hidden ? 'Izin aktif. Pastikan pengaturan peringatan dicentang.' : 'Izinkan notifikasi melalui pengaturan browser.')
  }
  notifications.parentElement.after(permit)
  notifications.addEventListener('change', async () => {
    if (native || !notifications.checked) return
    if (!window.Notification || await Notification.requestPermission() !== 'granted') {
      notifications.checked = false
      toast('Notifikasi browser tidak diizinkan. Peringatan di dashboard tetap aktif.')
    }
  })
  const offline = document.createElement('p')
  offline.hidden = true
  offline.className = 'danger'
  offline.textContent = 'Server tidak terjangkau. Status AI belum diketahui.'
  document.querySelector('nav').after(offline)
  navigator.serviceWorker?.addEventListener('message',e=>{if(e.data==='inbox')openPage('live')})
  let notified, pushActive=false, firstStatus=true
  window.loadPush=async()=>{
    const by=id=>document.getElementById(id)
    if (native) return
    by('device-push').hidden=false
    const info=by('push-status'),button=by('push-action')
    button.disabled=true
    if(!('PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window)){
      info.textContent='Web Push belum didukung di perangkat ini. Peringatan di halaman tetap tersedia.'
      return
    }
    try {
      const worker=await navigator.serviceWorker.ready
      const sub=await worker.pushManager.getSubscription()
      const request=data=>post('command',{command:'assistant',args:{op:'push',data}})
      const state=await request({op:'status',endpoint:sub?.endpoint})
      pushActive=state.enabled
      info.textContent=pushActive?'Langganan aktif di perangkat ini. Pengiriman saat aplikasi tertutup bergantung pada browser dan sistem.':'Pesan generik bisa diterima saat halaman ditutup di perangkat yang mendukung.'
      button.textContent=pushActive?'Cabut langganan':'Aktifkan di perangkat ini'
      button.disabled=false
      button.onclick=async()=>{
        button.disabled=true
        try{
          if(pushActive){
            await request({op:'remove',endpoint:sub.endpoint})
            await sub.unsubscribe()
          }else{
            if(await Notification.requestPermission()!=='granted')throw Error('Izin notifikasi belum diberikan.')
            const key=Uint8Array.from(atob(state.key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
            const subscription=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
            await request({op:'subscribe',subscription})
          }
          await window.loadPush()
        } catch(e){toast(e);button.disabled=false}
      }
    }catch(e){info.textContent='Status push belum tersedia. '+e.message}
  }
  window.myTwinWeb = async (command, args) => {
    if (command === 'assistant' && args.op === 'speak') {
      if (!window.speechSynthesis) throw Error('Perangkat tidak mendukung pembacaan suara.')
      const speech = new SpeechSynthesisUtterance(args.data.text)
      speech.lang = 'id-ID'
      speechSynthesis.speak(speech)
      return
    }
    const data = await post('command', {command, args}).catch(error => {
      if (command === 'whatsapp_status') {
        offline.hidden = false
        document.getElementById('nav-status').textContent = 'Offline'
        document.getElementById('nav-status').classList.remove('online')
      }
      throw error
    })
    if (command === 'whatsapp_status') {
      offline.hidden = true
      const event = data.assistant?.latestAlert
      // An old alert should not trigger a new notification every time the page opens.
      if(firstStatus) { notified=event?.id; firstStatus=false }
      if(event?.notify && event.id!==notified && Date.now()-event.updated<30000 &&
        window.Notification?.permission==='granted' && 'serviceWorker' in navigator) {
        notified=event.id
        navigator.serviceWorker.ready.then(async worker=>{
          const sub=await worker.pushManager?.getSubscription()
          if(sub && (await post('command',{command:'assistant',args:{op:'push',data:{op:'status',endpoint:sub.endpoint}}})).enabled)return
          const tag='mytwin-'+(event.tag||'active')
          if ((await worker.getNotifications({tag})).length) return
          await worker.showNotification('MyTwin',{
            body:'Ada pembaruan. Buka MyTwin untuk melihatnya.',tag,renotify:false
          })
        }).catch(()=>{})
      }
    }
    return data
  }
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
})()

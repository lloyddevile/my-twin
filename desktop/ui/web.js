(() => {
  const login = document.getElementById('login')
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
  async function post(route, body) {
    const response = await fetch('/api/' + route, {
      method:'POST', headers:{'Content-Type':'application/json'}, credentials:'same-origin',
      cache:'no-store', body:JSON.stringify(body), signal:AbortSignal.timeout(30000)
    })
    if (response.status === 401 && !login) location.replace('/')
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
        location.replace('/')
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
  document.querySelector('#modes [name=schedule]').parentElement.lastChild.textContent = ' Jadwalkan tidur setiap hari (waktu server)'
  document.querySelector('[name=notify]').parentElement.lastChild.textContent = ' Peringatan browser saat halaman terbuka, tanpa isi pesan'
  const notifications = document.querySelector('[name=notify]')
  const permit = document.createElement('button')
  permit.type = 'button'
  permit.className = 'inline-action'
  permit.textContent = 'Izinkan notifikasi di browser ini'
  permit.hidden = window.Notification?.permission === 'granted'
  permit.onclick = async () => {
    permit.hidden = !!window.Notification && await Notification.requestPermission() === 'granted'
    toast(permit.hidden ? 'Izin aktif. Pastikan pengaturan peringatan dicentang.' : 'Izinkan notifikasi melalui pengaturan browser.')
  }
  notifications.parentElement.after(permit)
  notifications.addEventListener('change', async () => {
    if (!notifications.checked) return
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
  let notified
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
      const event = data.assistant?.emergency
      if (event && event.id !== notified && window.Notification?.permission === 'granted' &&
          'serviceWorker' in navigator) {
        notified = event.id
        post('command', {command:'assistant', args:{op:'profile'}}).then(profile => {
          if (profile.config.notify && profile.emergency?.id === event.id) {
            return navigator.serviceWorker.ready.then(worker => worker.showNotification('MyTwin', {
              body:'Pesan penting. Buka Dashboard untuk mengambil alih.', tag:'mytwin-urgent'
            }))
          }
        }).catch(() => {})
      }
    }
    return data
  }
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
})()

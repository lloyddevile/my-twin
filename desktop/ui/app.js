const busy = document.querySelector('#busy')
const messageInput = document.querySelector('#msg')
const replyOutput = document.querySelector('#reply-output')
const whatsappForm = document.querySelector('#whatsapp-form')
const whatsappStart = document.querySelector('#whatsapp-start')
const whatsappStatus = document.querySelector('#whatsapp-status')
const whatsappStatusText = document.querySelector('#whatsapp-status-text')
const whatsappQr = document.querySelector('#whatsapp-qr')
const whatsappQrWrap = document.querySelector('#whatsapp-qr-wrap')
const allowedNumber = document.querySelector('#allowed-number')
const pairingNumber = document.querySelector('#pairing-number')
const pairingButton = document.querySelector('#whatsapp-pair')
const pageQr = document.querySelector('#wa-page-qr')
const pageQrWrap = document.querySelector('#wa-page-qr-wrap')
const whatsappInbox = document.querySelector('#whatsapp-inbox')
const stopButton = document.querySelector('#whatsapp-stop')
const feedback = document.querySelector('#feedback')
const help = document.querySelector('#message-help')
const invoke = (name, args = {}) => window.myTwinWeb
  ? window.myTwinWeb(name, args) : window.__TAURI__.core.invoke(name, args)
const byId = id => document.getElementById(id)
const api = (op, data = {}) => invoke('assistant', { op, data })

const settings = document.querySelector('#settings')
const simulate = document.querySelector('#simulate')
const resetButton = document.querySelector('#reset-button')
const refreshButton = document.querySelector('#refresh-button')
const connectionLabel = document.querySelector('#connection-label')

let status = { connection: 'idle', allowedNumber: '', allowedNumbers: [], messages: [] }
let selected = null
let configuring = false
let revision = 0
let pollTimer
let pollVersion = 0

document.querySelector('#settings-button').addEventListener('click', () => openPage('whatsapp'))
document.querySelector('#guide-button').addEventListener('click', () => document.querySelector('#guide').showModal())
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close())
}
settings.addEventListener('close', () => {
  if (!configuring) {
    allowedNumber.value = status.allowedNumber
    delete allowedNumber.dataset.edited
    refresh()
  }
})
refreshButton.addEventListener('click', async () => {
  refreshButton.disabled = true
  try { await syncWhatsapp() } finally { refreshButton.disabled = false }
})
resetButton.addEventListener('click', () => {
  selected = null
  showSelection()
})

function updateChart(messages) {
  const total = messages.length
  document.querySelector('#total').textContent = total
  const segments = []
  let offset = 0
  for (const row of document.querySelectorAll('.legend [data-kind]')) {
    const value = messages.filter(message => message.state === row.dataset.kind).length
    row.querySelector('b').textContent = value
    if (value) {
      const start = offset
      offset += value * 100 / total
      segments.push(getComputedStyle(row).getPropertyValue('--color') + ' ' + start + '% ' + offset + '%')
    }
  }
  const chart = document.querySelector('.chart')
  chart.style.background = total ? 'conic-gradient(' + segments.join(',') + ')' : ''
  chart.title = total ? 'Komposisi pesan dalam sesi ini' : 'Belum ada data dalam sesi ini'
}

function showOutput(text = '', error = false) {
  replyOutput.textContent = text || (status.assistant?.armed
    ? 'Menunggu pesan teks baru…'
    : 'Nyalakan Mode sibuk agar AI langsung membalas.')
  replyOutput.dataset.empty = String(!text)
  replyOutput.dataset.error = String(error)
  document.querySelector('#speak').hidden = !text.endsWith(' ✦') || error
}

function invalidate() {
  revision++
  if (!selected) showOutput()
}

function clearSelection() {
  selected = null
  showSelection()
}

function showSelection() {
  const item = selected || status.messages[0]
  messageInput.value = item?.text || ''
  if (item?.reply) showOutput(item.state==='sent'?item.reply:item.reply+'\n'+item.reason,item.state==='unknown')
  else if (item?.reason) showOutput(item.reason, item.state === 'unknown')
  else showOutput()
  refresh()
}

function refresh() {
  syncControls(status.assistant)
  const locked = configuring || mediaBusy || modeChanging
  document.querySelector('#settings-button').disabled = locked
  simulate.disabled = locked
  allowedNumber.disabled = locked
  whatsappStart.disabled = locked || status.connection === 'pairing'
  pairingNumber.disabled = locked
  pairingButton.disabled = locked || status.connection === 'pairing'
  stopButton.disabled = locked
  stopButton.hidden = ['idle', 'loggedOut'].includes(status.connection)
  byId('wa-pair-page').disabled = locked || ['connecting', 'pairing', 'qr', 'open'].includes(status.connection)
  byId('wa-start-qr').disabled = locked || ['connecting', 'pairing', 'qr', 'open'].includes(status.connection)
  byId('wa-stop-page').disabled = locked || ['idle', 'loggedOut'].includes(status.connection)
  byId('wa-stop-page').hidden = ['idle', 'loggedOut'].includes(status.connection)
  whatsappStart.textContent = status.connection === 'loggedOut' ? 'Tautkan ulang' :
    status.connection === 'open' ? 'Simpan nomor' : 'Mulai WhatsApp'
  byId('raw-button').hidden = !(selected || status.messages[0])?.analyzed
  help.textContent = status.assistant?.armed
    ? 'Balasan otomatis aktif untuk ' + contacts().filter(c=>!c.manual).length + ' kontak.'
    : status.selfContact ? 'Keluarkan nomor akun dari daftar kontak yang dibalas AI.'
      : 'Nyalakan Mode sibuk untuk membalas pesan baru secara otomatis.'
  for (const card of whatsappInbox.querySelectorAll('button')) {
    card.disabled = locked
    card.setAttribute('aria-pressed', String(card.dataset.id === selected?.id))
  }
}

function renderMessages(messages) {
  if (!messages.length) {
    const empty = document.createElement('p')
    empty.className = 'message-empty'
    empty.textContent = status.selfContact
      ? 'Nomor kontak sama dengan akunmu. Ganti nomor pengirim di WhatsApp.'
      : 'Belum ada pesan masuk.'
    whatsappInbox.replaceChildren(empty)
    selected = null
    showSelection()
    return
  }
  const delivery = labels
  whatsappInbox.replaceChildren(...messages.map(message => {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'message-card'
    card.dataset.id = message.id
    card.dataset.state = message.state
    const sender = document.createElement('strong')
    sender.textContent = message.kind && !message.analyzed
      ? 'Analisis ' + ({ audio: 'voice note', image: 'foto', video: 'video' })[message.kind]
      : '+' + (message.number || status.allowedNumber) + ' · ' + delivery[message.delivery||message.state]
    const text = document.createElement('span')
    text.textContent = message.text
    card.append(sender, text)
    if (message.reply) {
      const reply = document.createElement('span')
      reply.className = 'message-reply'
      reply.textContent = message.reply
      card.append(reply)
    }
    card.addEventListener('click', () => {
      if (message.kind && !message.analyzed) {
        analyzeMessage(message)
        return
      }
      selected = message
      showSelection()
    })
    return card
  }))
  if (selected) selected = messages.find(message => message.id === selected.id) || null
  showSelection()
}

function applyStatus(next) {
  const previous = status
  status = next
  if(activeContact && !contacts().some(c=>c.number===activeContact)) {
    activeContact=''
    if(byId('simulation-dialog').open)byId('simulation-dialog').close()
    if(page!=='home')openPage(page)
  }
  if(!activeContact)activeContact=status.allowedNumber
  if(JSON.stringify(previous.allowedNumbers)!==JSON.stringify(next.allowedNumbers))picker('contact-choice')
  if (previous.assistant && next.assistant?.version !== previous.assistant.version) {
    invalidate()
    if (page !== 'home' && profile && profile.version !== next.assistant?.version) openPage(page)
  }
  if (selected && !status.messages.some(message => message.id === selected.id)) selected = null
  const labels = {
    idle: 'Belum dimulai', connecting: 'Menghubungkan…', retry: 'Mencoba terhubung lagi…',
    qr: 'Pindai QR dengan WhatsApp', pairing: 'Masukkan pairing code di WhatsApp', open: 'Terhubung',
    loggedOut: 'Sesi berakhir. Tautkan ulang perangkat.',
    error: 'Koneksi gagal. Periksa sesi dan coba lagi.'
  }
  whatsappStatus.dataset.state = status.connection === 'loggedOut' ? 'error' : status.connection
  whatsappStatusText.textContent = (labels[status.connection] || 'Tidak terhubung') +
    (status.allowedNumber ? ' · +' + status.allowedNumber : '')
  connectionLabel.textContent = labels[status.connection] || 'Tidak terhubung'
  if (status.connection === 'loggedOut') connectionLabel.textContent = 'Tautkan ulang'
  if (status.connection === 'error') connectionLabel.textContent = 'Koneksi gagal'
  if (status.connection === 'retry') connectionLabel.textContent = 'Mencoba lagi…'
  if (status.connection === 'qr') connectionLabel.textContent = 'Pindai QR'
  if (status.connection === 'pairing') connectionLabel.textContent = 'Pairing code'
  document.querySelector('#session-hint').textContent = status.connection === 'open'
    ? (window.myTwinWeb ? 'Sesi tersimpan di server. Keluar dari browser tidak menghentikan WhatsApp.' :
      'MyTwin menyimpan sesi di perangkat ini dan menyambung kembali saat dibuka.')
    : status.connection === 'loggedOut'
      ? 'Sesi tidak bisa digunakan lagi. Pilih Tautkan ulang untuk memindai QR baru.'
      : 'Setelah login pertama, MyTwin memakai sesi yang tersimpan saat dibuka kembali.'
  byId('self-warning').hidden = !status.selfContact
  if (status.selfContact) connectionLabel.textContent = 'Ganti nomor kontak'
  if (status.connection === 'qr' && status.qrDataUrl) whatsappQr.src = status.qrDataUrl
  else whatsappQr.removeAttribute('src')
  whatsappQrWrap.classList.toggle('visible', status.connection === 'qr' && !!status.qrDataUrl)
  const pairingHint = byId('pairing-help')
  if (status.connection === 'pairing' && status.pairingCode) {
    pairingHint.textContent = 'Kode pairing: ' + status.pairingCode + '. Di WhatsApp buka Perangkat tertaut → Tautkan perangkat → Tautkan dengan nomor telepon.'
  } else if (status.connection !== 'pairing') {
    pairingHint.textContent = 'Masukkan nomor akun yang akan ditautkan, lalu pilih pairing code. Nomor ini berbeda dari nomor pengirim di atas.'
  }
  byId('wa-page-status').textContent = labels[status.connection] || 'Tidak terhubung'
  byId('wa-page-status').classList.toggle('online', status.connection === 'open')
  byId('nav-status').textContent = status.connection === 'open' ? 'WA aktif' : 'WA offline'
  byId('nav-status').classList.toggle('online', status.connection === 'open')
  byId('link-account').hidden = status.connection === 'open'
  byId('wa-stop-page').hidden = ['idle', 'loggedOut'].includes(status.connection)
  if (status.connection === 'qr' && status.qrDataUrl) pageQr.src = status.qrDataUrl
  else pageQr.removeAttribute('src')
  pageQrWrap.classList.toggle('visible', status.connection === 'qr' && !!status.qrDataUrl)
  byId('wa-pair-code').textContent = status.pairingCode
    ? 'Pairing code: ' + status.pairingCode + '. Di WhatsApp pilih Perangkat tertaut → Tautkan perangkat → Tautkan dengan nomor telepon.'
    : status.connection === 'pairing' ? 'Meminta pairing code…'
      : 'Pilih QR atau masukkan nomor akun lalu minta pairing code. Ini nomor akun yang ditautkan, bukan kontak AI.'
  updateChart(status.messages)
  renderMessages(status.messages)
  refresh()
}

async function syncWhatsapp(command = 'whatsapp_status', args = {}) {
  clearTimeout(pollTimer)
  const version = ++pollVersion
  const changing = command !== 'whatsapp_status'
  if (changing) {
    configuring = true
    feedback.textContent = ''
    refresh()
  }
  try {
    const next = await invoke(command, args)
    if (version !== pollVersion) return
    if (!allowedNumber.dataset.edited) allowedNumber.value = next.allowedNumber
    if (!changing && !settings.open) feedback.textContent = ''
    applyStatus(next)
    return next
  } catch (error) {
    if (version !== pollVersion) return
    feedback.textContent = String(error)
    if (!changing) {
      // A failed browser poll is not a command to switch the server to
      // Available. Retain last known mode and show connectivity separately.
      connectionLabel.textContent = 'Server tidak terjangkau'
      whatsappStatus.dataset.state = 'error'
      whatsappStatusText.textContent = 'Server tidak terjangkau · status terakhir dipertahankan'
    }
    if (changing) throw error
  } finally {
    if (version === pollVersion) {
      configuring = false
      refresh()
      if (changing || status.assistant || !['idle', 'loggedOut', 'error'].includes(status.connection)) {
        pollTimer = setTimeout(syncWhatsapp, 2000)
      }
    }
  }
}

whatsappForm.addEventListener('submit', event => {
  event.preventDefault()
  if (configuring) return
  const number=allowedNumber.value
  if (contacts().length>1 && !confirm('Ganti semua kontak yang diizinkan dengan nomor ini? Gunakan menu WhatsApp untuk menambah tanpa mengganti.')) return
  syncWhatsapp('whatsapp_start', { number }).catch(toast)
})
pairingButton.addEventListener('click', () => {
  if (!configuring) syncWhatsapp('whatsapp_pair', { number: allowedNumber.value, account: pairingNumber.value })
})
stopButton.addEventListener('click', () => syncWhatsapp('whatsapp_stop'))
allowedNumber.addEventListener('input', () => {
  feedback.textContent = ''
  allowedNumber.dataset.edited = 'true'
  refresh()
})
busy.addEventListener('change', () => changeMode(busy.checked ? 'busy' : 'available'))
document.querySelector('#takeover').addEventListener('click', async () => {
  try {
    const dismiss=byId('takeover').textContent==='Tutup'
    status.assistant = await api(dismiss?'dismiss':'takeover', { emergency: status.assistant?.emergency?.id })
    await syncWhatsapp()
    if(!dismiss)showOutput('Balasan otomatis dijeda. Kamu memegang kendali.')
    refresh()
  } catch (error) { toast(error) }
})
document.querySelector('#reply-mode').addEventListener('click', () => {
  if (status.selfContact) {
    openPage('whatsapp')
  } else openPage('modes')
})
byId('raw-button').addEventListener('click', async () => {
  const item = selected || status.messages[0]
  if (!item) return
  try {
    const text = await api('raw', { id: item.id })
    byId('raw-text').textContent = text
    byId('raw-dialog').showModal()
  } catch (error) { toast(error) }
})
byId('raw-dialog').addEventListener('close', () => { byId('raw-text').textContent = '' })
byId('speak').addEventListener('click', async () => {
  try { await api('speak', { text: replyOutput.textContent }) } catch (error) { toast(error) }
})

simulate.addEventListener('click', () => {
  picker('simulation-contact')
  byId('simulation-via').textContent=''
  byId('fix-sim').hidden=true
  byId('simulation-input').value = ''
  byId('simulation-result').textContent = ''
  byId('simulation-dialog').showModal()
})
byId('run-simulation').addEventListener('click', async () => {
  const text = byId('simulation-input').value.trim()
  if (!text) return toast('Tulis contoh pesan terlebih dahulu.')
  const button = byId('run-simulation')
  button.disabled = true
  byId('simulation-result').textContent = 'Menjalankan alur AI…'
  try {
    const number=selectedNumber()
    const result = await runJob('simulate', {
      number, asContact:true, version: status.assistant.version, text
    })
    if(number!==selectedNumber()||text!==byId('simulation-input').value.trim())return
    byId('simulation-result').textContent = result.result
    byId('simulation-via').textContent = result.via||''
    byId('fix-sim').hidden=false
  } catch (error) {
    byId('simulation-result').textContent = String(error)
  } finally { button.disabled = false }
})

byId('simulation-input').oninput=()=>{
  byId('fix-sim').hidden=true
  byId('simulation-via').textContent=byId('simulation-result').textContent=''
}

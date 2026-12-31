const busy = document.querySelector('#busy')
const messageInput = document.querySelector('#msg')
const draftButton = document.querySelector('#draft-button')
const draftOutput = document.querySelector('#draft-output')
const charCount = document.querySelector('#char-count')
const draftForm = document.querySelector('#draft-form')

const whatsappForm = document.querySelector('#whatsapp-form')
const whatsappStart = document.querySelector('#whatsapp-start')
const whatsappStatus = document.querySelector('#whatsapp-status')
const whatsappStatusText = document.querySelector('#whatsapp-status-text')
const whatsappQr = document.querySelector('#whatsapp-qr')
const whatsappQrWrap = document.querySelector('#whatsapp-qr-wrap')
const allowedNumber = document.querySelector('#allowed-number')
const whatsappInbox = document.querySelector('#whatsapp-inbox')
const whatsappSend = document.querySelector('#whatsapp-send')
const sendConfirm = document.querySelector('#send-confirm')

const stopButton = document.querySelector('#whatsapp-stop')
const feedback = document.querySelector('#feedback')
const help = document.querySelector('#message-help')
const invoke = (name, args = {}) => window.__TAURI__.core.invoke(name, args)

const settings = document.querySelector('#settings')
const simulate = document.querySelector('#simulate')
const resetButton = document.querySelector('#reset-button')
const refreshButton = document.querySelector('#refresh-button')
const connectionLabel = document.querySelector('#connection-label')

document.querySelector('#settings-button').addEventListener('click', () => settings.showModal())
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
  try {
    await syncWhatsapp()
  } finally {
    refreshButton.disabled = false
  }
})
function setExample(text) {
  clearSelection()
  messageInput.value = text
  refresh()
  messageInput.focus()
}
simulate.addEventListener('click', () => setExample('Kamu lagi sibuk?'))
resetButton.addEventListener('click', () => setExample(''))

function updateChart(messages) {
  const total = messages.length
  document.querySelector('#total').textContent = total
  const segments = []
  let offset = 0
  for (const row of document.querySelectorAll('[data-kind]')) {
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

let status = { connection: 'idle', allowedNumber: '', messages: [] }
let selected = null
let draft = null
let generating = false
let sending = false
let configuring = false
let revision = 0
let pollTimer
let pollVersion = 0

function showOutput(text = '', error = false) {
  byId('speak').hidden = !text.startsWith('[Asisten AI]') || error
  draftOutput.textContent = text || (busy.checked ? 'Pilih pesan atau coba simulasi, lalu buat draf.' : 'Aktifkan mode sibuk untuk membuat draf.')
  draftOutput.dataset.empty = String(!text)
  draftOutput.dataset.error = String(error)
}

function invalidate() {
  revision++
  draft = null
  if (sendConfirm.open) sendConfirm.close('cancel')
  showOutput()
}

function clearSelection() {
  if (selected) messageInput.value = ''
  selected = null
  invalidate()
}

function isCurrent(message) {
  return status.connection === 'open' && message.number === status.allowedNumber &&
    allowedNumber.value === message.number &&
    status.messages.some(item => item.id === message.id && item.state === 'ready' && item.text === message.text)
}

function canSend() {
  return !generating && !configuring && !sending && busy.checked && selected &&
    draft?.id === selected.id && draft.number === selected.number && isCurrent(selected)
}

function refresh() {
  syncControls(status.assistant)
  const locked = configuring || sending || mediaBusy || modeChanging
  const count = Array.from(messageInput.value).length
  charCount.textContent = count + ' / 1000'
  simulate.disabled = resetButton.disabled = locked || generating
  document.querySelector('#settings-button').disabled = locked
  draftButton.querySelector('span').textContent = generating ? 'Membuat draf…' : 'Buat draf'
  messageInput.disabled = locked || generating
  allowedNumber.disabled = locked
  whatsappStart.disabled = locked
  stopButton.disabled = locked
  stopButton.hidden = ['idle', 'loggedOut'].includes(status.connection)
  whatsappStart.textContent = status.connection === 'loggedOut' ? 'Tautkan ulang' :
    status.connection === 'open' ? 'Simpan nomor' : 'Mulai WhatsApp'
  draftButton.disabled = locked || generating || !busy.checked || !messageInput.value.trim() ||
    count > 1000 || (selected && !isCurrent(selected))
  whatsappSend.disabled = !canSend()
  byId('raw-button').hidden = !selected?.analyzed
  help.textContent = count > 1000 ? 'Pesan melebihi batas 1000 karakter. Balas sendiri.' :
    selected?.analyzed ? 'Periksa hasil AI sebelum membalas +' + selected.number + '.' :
    selected ? 'Membalas +' + selected.number + ' · Mengedit pesan mengubahnya menjadi simulasi.' :
      'Simulasi lokal · Pilih pesan dari kotak masuk untuk mengirim.'
  for (const card of whatsappInbox.querySelectorAll('button')) {
    card.disabled = locked || generating || card.dataset.state !== 'ready' ||
      allowedNumber.value !== status.allowedNumber || status.connection !== 'open'
    card.setAttribute('aria-pressed', String(card.dataset.id === selected?.id))
  }
}

function renderMessages(messages) {
  if (!messages.length) {
    const empty = document.createElement('p')
    empty.className = 'message-empty'
    empty.textContent = status.selfContact
      ? 'Nomor kontak sama dengan akunmu. Klik Ganti nomor dan isi nomor pengirim lain.'
      : 'Belum ada pesan masuk.'
    whatsappInbox.replaceChildren(empty)
    return
  }
  const labels = { sent: 'Terkirim', simulated: 'Simulasi tanpa kirim', sending: 'Mengirim…', unknown: 'Periksa WhatsApp', ready: 'Pilih untuk membalas' }
  whatsappInbox.replaceChildren(...messages.map(message => {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'message-card'
    card.dataset.id = message.id
    card.dataset.state = message.state
    const sender = document.createElement('strong')
    const needsAnalysis = message.kind && !message.analyzed
    sender.textContent = needsAnalysis ? 'Analisis ' + ({ audio:'voice note', image:'foto', video:'video' })[message.kind] : '+' + status.allowedNumber + ' · ' + labels[message.state]
    const text = document.createElement('span')
    text.textContent = message.text
    card.append(sender, text)
    card.addEventListener('click', () => {
      if (needsAnalysis) {
        analyzeMessage(message)
        return
      }
      if (status.assistant?.armed) byId('takeover').click()
      invalidate()
      selected = { ...message, number: status.allowedNumber }
      messageInput.value = message.text
      refresh()
      if (window.innerWidth <= 900) document.querySelector('.studio').scrollIntoView({block:'center'})
    })
    return card
  }))
}

function applyStatus(next) {
  const previous = status
  status = next
  if (previous.assistant && next.assistant?.version !== previous.assistant.version) {
    invalidate()
    if (page !== 'home' && profile && profile.version !== next.assistant?.version) openPage(page)
  }
  if (selected && !isCurrent(selected) && !sending) clearSelection()
  const labels = {
    idle: 'Belum dimulai', connecting: 'Menghubungkan…', retry: 'Mencoba terhubung lagi…',
    qr: 'Pindai QR dengan WhatsApp', open: 'Terhubung',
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
  document.querySelector('#session-hint').textContent = status.connection === 'open'
    ? 'MyTwin menyimpan sesi di perangkat ini. Hentikan WhatsApp hanya memutus koneksi sampai kamu membuka MyTwin lagi.'
    : status.connection === 'loggedOut'
      ? 'Sesi tidak bisa digunakan lagi. Pilih Tautkan ulang untuk memindai QR baru.'
      : 'Setelah login pertama, MyTwin memakai sesi yang tersimpan saat dibuka kembali.'
  byId('self-warning').hidden = !status.selfContact
  if (status.selfContact) connectionLabel.textContent = 'Ganti nomor kontak'
  const qr = status.connection === 'qr' && status.qrDataUrl
  if (qr) whatsappQr.src = qr
  else whatsappQr.removeAttribute('src')
  whatsappQrWrap.classList.toggle('visible', Boolean(qr))
  if (previous.selfContact !== status.selfContact || previous.allowedNumber !== status.allowedNumber || JSON.stringify(previous.messages) !== JSON.stringify(status.messages)) {
    updateChart(status.messages)
    renderMessages(status.messages)
  }
  refresh()
}

async function syncWhatsapp(command = 'whatsapp_status', args = {}) {
  clearTimeout(pollTimer)
  const version = ++pollVersion
  const changing = command !== 'whatsapp_status'
  if (changing) {
    configuring = true
    feedback.textContent = ''
    clearSelection()
    refresh()
  }
  try {
    const next = await invoke(command, args)
    if (version !== pollVersion) return
    if (!allowedNumber.dataset.edited) allowedNumber.value = next.allowedNumber
    if (!changing && !settings.open) feedback.textContent = ''
    applyStatus(next)
  } catch (error) {
    if (version !== pollVersion) return
    feedback.textContent = String(error)
    if (!changing) {
      applyStatus({ connection: 'idle', allowedNumber: '', messages: [] })
      connectionLabel.textContent = 'Layanan gagal'
    }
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
  if (!configuring && !sending) syncWhatsapp('whatsapp_start', { number: allowedNumber.value })
})
stopButton.addEventListener('click', () => syncWhatsapp('whatsapp_stop'))
allowedNumber.addEventListener('input', () => {
  feedback.textContent = ''
  allowedNumber.dataset.edited = 'true'
  clearSelection()
  refresh()
})
busy.addEventListener('change', () => changeMode(busy.checked ? 'busy' : 'available'))
messageInput.addEventListener('input', () => {
  selected = null
  invalidate()
  refresh()
})

draftForm.addEventListener('submit', async event => {
  event.preventDefault()
  if (draftButton.disabled) return
  invalidate()
  const version = revision
  const started = performance.now()
  generating = true
  showOutput('Menunggu Ollama…')
  refresh()
  try {
    if (selected) {
      const result = await invoke('whatsapp_draft', { id: selected.id, busy: busy.checked })
      if (revision !== version) return
      draft = result
      showOutput(result.text)
    } else {
      const result = await invoke('draft', { text: messageInput.value, busy: busy.checked })
      if (revision === version) showOutput(result)
    }
  } catch (error) {
    if (revision === version) showOutput(String(error), true)
  } finally {
    lastDraftTime = performance.now() - started
    generating = false
    refresh()
  }
})

whatsappSend.addEventListener('click', () => {
  if (!canSend()) return
  document.querySelector('#recipient').textContent = '+' + draft.number
  document.querySelector('#original').textContent = selected.text
  document.querySelector('#preview').textContent = draft.text
  sendConfirm.showModal()
})

sendConfirm.querySelector('form').addEventListener('submit', async event => {
  event.preventDefault()
  const confirmed = event.submitter?.value === 'send' && sendConfirm.open && canSend()
  sendConfirm.close()
  if (!confirmed) return
  const { token, number } = draft
  sending = true
  clearSelection()
  showOutput('Mengirim…')
  refresh()
  try {
    await invoke('whatsapp_send', { token })
    showOutput('Balasan terkirim ke +' + number + '.')
  } catch (error) {
    showOutput(String(error), true)
  } finally {
    await syncWhatsapp()
    sending = false
    refresh()
  }
})


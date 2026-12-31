const byId = id => document.getElementById(id)
const api = (op, data = {}) => invoke('assistant', { op, data })
const modes = { busy: 'Sibuk', available: 'Tersedia', focus: 'Fokus', gaming: 'Gaming', sleep: 'Tidur' }
const descriptions = {
  history: 'Baca kembali percakapan yang sudah kamu izinkan untuk disimpan.',
  memory: 'Pilih apa yang boleh diingat MyTwin dan berapa lama.',
  style: 'Tentukan gaya bahasa dan batas informasi yang boleh digunakan AI.',
  modes: 'Pilih kapan MyTwin membantu dan kapan kamu memegang kendali.',
  analytics: 'Ikuti aktivitas pesan pada sesi ini dan riwayat yang tersimpan.',
  preferences: 'Atur koneksi, model lokal, dan pemberitahuan.',
  system: 'Pantau sumber daya laptop dan model lokal.'
}
let page = 'home'
let profile
let pageVersion = 0
let ticker
let toastTimer
let before
let modeChanging = false
let mediaBusy = false
let lastDraftTime = null

function toast(text) {
  clearTimeout(toastTimer)
  byId('toast').textContent = String(text)
  byId('toast').hidden = false
  toastTimer = setTimeout(() => { byId('toast').hidden = true }, 4500)
}

function syncControls(state) {
  if (!state) return
  const active = ['busy', 'gaming'].includes(state.mode)
  if (busy.checked !== active && !modeChanging) {
    busy.checked = active
    invalidate()
  }
  byId('active-model').textContent = state.model
  byId('mode-title').textContent = state.mode === 'available' ? 'Mode sibuk' : 'Mode ' + modes[state.mode].toLowerCase()
  byId('busy-label').textContent = state.scheduled ? 'Sesuai jadwal' : state.mode === 'available' ? 'Nonaktif' :
    active && !state.armed ? 'Draf manual' : 'Aktif'
  const badge = byId('reply-mode')
  badge.hidden = status.connection !== 'open'
  badge.textContent = status.selfContact ? 'Ganti nomor' : state.armed ? 'Otomatis' : 'Manual'
  badge.title = status.selfContact ? 'Atur nomor pengirim' : 'Atur balasan otomatis di halaman Mode'
  busy.disabled = sending || modeChanging || state.scheduled
  byId('alerts').hidden = !state.armed && !state.notice
  byId('notice').textContent = state.armed ? 'Balasan otomatis aktif untuk +' + status.allowedNumber : state.notice
  byId('takeover').textContent = state.armed ? 'Ambil alih' : 'Tutup'
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode))
    button.disabled = state.scheduled || modeChanging
  }
  byId('auto-preview').textContent = status.selfContact
    ? 'Buka WhatsApp dan ganti nomor akunmu dengan nomor pengirim lain.'
    : state.preview || 'Pesan teks baru diproses Qwen secara berurutan.'
  byId('arm').disabled = status.selfContact || state.armed || !byId('auto-consent').checked || status.connection !== 'open'
  byId('arm').textContent = state.armed ? 'Aktif untuk sesi ini' : 'Aktifkan untuk sesi ini'
}

async function changeMode(mode) {
  if (modeChanging) return
  modeChanging = true
  invalidate()
  refresh()
  try {
    const data = await api('mode', { mode })
    status.assistant = data
    if (profile) profile.version = data.version
    byId('auto-consent').checked = false
  } catch (error) {
    toast(error)
  } finally {
    modeChanging = false
    syncControls(status.assistant)
    refresh()
    await syncWhatsapp()
  }
}

function element(tag, text, className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

function metrics(id, values) {
  byId(id).replaceChildren(...Object.entries(values).map(([label, value]) => {
    const div = element('div', label)
    div.append(element('b', value))
    return div
  }))
}

function drawHistory(rows, append = false) {
  const list = byId('timeline')
  if (!append) list.replaceChildren()
  const labels = { kontak: 'Kontak', pemilik: 'Kamu', asisten: 'Asisten', otomatis: 'Otomatis' }
  list.prepend(...rows.map(row => {
    const div = element('div', row.body, 'bubble ' + (row.role === 'kontak' ? 'inbound' : 'outbound'))
    div.prepend(element('small', labels[row.role] + ' · ' + new Date(row.at).toLocaleString('id-ID')))
    return div
  }))
  if (!list.childElementCount) list.textContent = 'Belum ada pesan tersimpan.'
  before = rows[0]?.id
  byId('older').hidden = rows.length < 100
}

function drawAnalytics(stats) {
  const messages = status.messages
  metrics('session-counts', {
    'Pesan masuk': messages.length,
    'Sudah terkirim': messages.filter(m => m.state === 'sent').length,
    'Menunggu balasan': messages.filter(m => m.state === 'ready').length,
    'Periksa WhatsApp': messages.filter(m => m.state === 'unknown').length
  })
  const days = new Map()
  for (const entry of stats) {
    if (!days.has(entry.day)) days.set(entry.day, [0, 0])
    days.get(entry.day)[entry.role === 'kontak' ? 0 : 1] += entry.count
  }
  const max = Math.max(1, ...Array.from(days.values(), pair => pair[0] + pair[1]))
  const box = byId('daily')
  box.textContent = days.size ? '' : 'Belum ada data riwayat.'
  for (const [day, [received, sent]] of days) {
    const bar = element('div', '', 'bar')
    bar.style.width = (received + sent) / max * 100 + '%'
    const start = received / (received + sent) * 100
    bar.style.background = 'linear-gradient(90deg,var(--lime) ' + start + '%,var(--purple) ' + start + '%)'
    box.append(element('p', day + ' · ' + received + ' masuk · ' + sent + ' keluar'), bar)
  }
}

function drawSystem(data) {
  const gb = bytes => (bytes / 1073741824).toFixed(1) + ' GB'
  const duration = lastDraftTime ?? status.assistant?.latency
  metrics('resources', {
    CPU: data.cpu + '%', 'RAM terpakai': gb(data.total - data.free),
    'RAM total': gb(data.total), 'Draf terakhir': duration ? (duration / 1000).toFixed(1) + ' dtk' : '—'
  })
  byId('models').replaceChildren(
    element('p', data.online ? 'Ollama aktif · ' + data.models.join(', ') : 'Ollama tidak terhubung', 'bubble'),
    element('p', data.whisper ? 'Whisper lokal tersedia' : 'Jalankan setup-media.sh untuk memasang Whisper.', 'bubble'),
    ...data.running.map(m => element('p', m.name + ' · ' + gb(m.size) + ' dimuat', 'bubble')))
}

async function openPage(name) {
  const version = ++pageVersion
  clearInterval(ticker)
  page = name
  profile = null
  byId('review-area').hidden = true
  byId('review-text').value = ''
  byId('timeline').replaceChildren()
  byId('summary-text').textContent = ''
  byId('home').hidden = name !== 'home'
  byId('workspace').hidden = name === 'home'
  for (const button of document.querySelectorAll('[data-page]')) {
    if (button.dataset.page === name) {
      button.setAttribute('aria-current', 'page')
      byId('page-title').textContent = button.textContent
    } else button.removeAttribute('aria-current')
  }
  for (const section of document.querySelectorAll('.sheet section')) section.hidden = true
  window.scrollTo(0, 0)
  if (name === 'home') return
  byId('description').textContent = descriptions[name]
  byId('scope').textContent = 'Memuat…'
  byId('auto-consent').checked = false
  try {
    const result = await api('profile')
    if (version !== pageVersion) return
    profile = result
    byId('erase').disabled = !profile.number
    document.querySelector('[name=memory]').disabled = !profile.number
    byId('scope').textContent = name === 'system' ? 'Perangkat lokal' : profile.number ? '+' + profile.number : 'Profil simulasi'
    if (['history', 'analytics', 'memory'].includes(name)) {
      const data = await api('history')
      if (version !== pageVersion || result.number !== data.number) return
      drawHistory(data.rows)
      drawAnalytics(data.stats)
      byId('summary-text').textContent = data.summary || 'Belum ada ringkasan.'
      byId('summarize').disabled = !profile.config.memory || !data.rows.length
    }
    if (name === 'system' || name === 'preferences') {
      const data = await api('monitor')
      if (version !== pageVersion) return
      if (name === 'system') {
        drawSystem(data)
        ticker = setInterval(async () => {
          try {
            const next = await api('monitor')
            if (version === pageVersion) drawSystem(next)
          } catch (error) { toast(error) }
        }, 5000)
      }
      for (const key of ['model', 'vision']) {
        const select = document.querySelector('[name=' + key + ']')
        const names = new Set([profile.config[key], ...data.models])
        select.replaceChildren(...Array.from(names, value => new Option(value, value)))
      }
    }
    for (const field of byId(name).querySelectorAll('[name]')) {
      const value = profile.config[field.name]
      if (field.type === 'checkbox') field.checked = value
      else field.value = value
    }
    syncControls(result)
    byId(name).hidden = false
  } catch (error) {
    byId('scope').textContent = 'Gagal memuat'
    toast(error)
  }
}

function scope() {
  return { number: profile.number, version: profile.version }
}

async function commit(op, fields) {
  const version = pageVersion
  try {
    const state = await api(op, { ...scope(), ...fields })
    invalidate()
    status.assistant = state
    refresh()
    if (version === pageVersion) await openPage(page)
    toast(op === 'clear' ? 'Riwayat dihapus.' : op === 'arm' ? 'Balasan otomatis aktif.' : 'Pengaturan tersimpan.')
  } catch (error) { toast(error) }
}

async function runJob(op, data) {
  const job = await api(op, data)
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, 800))
    const state = await api('job', { job })
    if (state.error) throw new Error(state.error)
    if (state.done) return state
  }
}

async function analyzeMessage(message) {
  if (mediaBusy || !status.assistant) return
  clearSelection()
  mediaBusy = true
  refresh()
  showOutput('Menganalisis media lokal…')
  const version = revision
  try {
    await runJob('analyze', { number: status.allowedNumber, version: status.assistant.version, id: message.id })
    await syncWhatsapp()
    if (version === revision) {
      mediaBusy = false
      refresh()
      Array.from(whatsappInbox.children).find(card => card.dataset.id === message.id)?.click()
    }
  } catch (error) {
    if (version === revision) showOutput(String(error), true)
  } finally {
    mediaBusy = false
    refresh()
  }
}

for (const button of document.querySelectorAll('[data-page]')) {
  button.onclick = () => openPage(button.dataset.page)
}
for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = () => changeMode(button.dataset.mode)
}
for (const form of document.querySelectorAll('[data-config]')) {
  form.onsubmit = event => {
    event.preventDefault()
    const config = { ...profile.config }
    for (const field of form.querySelectorAll('[name]')) {
      config[field.name] = field.type === 'checkbox' ? field.checked :
        typeof config[field.name] === 'number' ? Number(field.value) : field.value
    }
    commit('save', { config })
  }
}
byId('older').onclick = async () => {
  const version = pageVersion
  try {
    const result = await api('history', { before })
    if (version === pageVersion && result.number === profile.number) drawHistory(result.rows, true)
  } catch (error) { toast(error) }
}
byId('summarize').onclick = async () => {
  const version = pageVersion
  byId('summarize').disabled = true
  byId('summary-text').textContent = 'Meringkas dengan Ollama…'
  try {
    const state = await runJob('summary', scope())
    if (version === pageVersion) {
      byId('summary-text').textContent = 'Usulan AI belum disimpan. Periksa detail dan nama.'
      byId('review-area').hidden = false
      byId('review-text').value = state.result
      byId('review').dataset.job = state.id
    }
  } catch (error) {
    if (version === pageVersion) byId('summary-text').textContent = String(error)
  } finally {
    if (version === pageVersion) byId('summarize').disabled = false
  }
}
byId('review').onclick = () => commit('review', {
  text: byId('review-text').value, job: byId('review').dataset.job
})
for (const key of ['erase', 'erase-all']) {
  byId(key).onclick = () => {
    const dialog = byId('delete-dialog')
    dialog.dataset.all = String(key === 'erase-all')
    byId('delete-copy').textContent = 'Hapus riwayat dan ringkasan ' +
      (key === 'erase-all' ? 'semua kontak' : '+' + profile.number) + '? Tindakan ini tidak dapat dibatalkan.'
    dialog.showModal()
  }
}
byId('delete-dialog').querySelector('form').onsubmit = event => {
  event.preventDefault()
  byId('delete-dialog').close()
  if (event.submitter?.value === 'delete') commit('clear', { all: byId('delete-dialog').dataset.all === 'true' })
}
byId('takeover').onclick = async () => {
  try {
    status.assistant = await api('takeover')
    byId('auto-consent').checked = false
    syncControls(status.assistant)
  } catch (error) { toast(error) }
}
byId('auto-consent').onchange = () => syncControls(status.assistant)
byId('arm').onclick = () => commit('arm', {
  consent: byId('auto-consent').checked,
  simulation: byId('auto-simulation')?.checked !== false
})
byId('reply-mode').onclick = () => {
  if (status.selfContact) {
    settings.showModal()
    allowedNumber.select()
  } else {
    openPage('modes')
  }
}
byId('open-wa').onclick = () => { openPage('home'); settings.showModal() }
byId('raw-button').onclick = async () => {
  const item = selected
  try {
    const text = await api('raw', { id: item.id })
    if (item === selected) {
      byId('raw-text').textContent = text
      byId('raw-dialog').showModal()
    }
  } catch (error) { toast(error) }
}
byId('raw-dialog').onclose = () => { byId('raw-text').textContent = '' }
byId('speak').onclick = async () => {
  try { await api('speak', { text: draftOutput.textContent }) } catch (error) { toast(error) }
}

showOutput()
updateChart([])
refresh()
syncWhatsapp()

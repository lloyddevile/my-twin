// The selection belongs to this window. Never change the server's default number to browse.
let activeContact = ''
const contacts = () =>
  status.contacts ||
  (status.allowedNumbers || [status.allowedNumber]).filter(Boolean).map((number) => ({ number }))
const contactName = (c) => c?.name || (c?.number ? '+' + c.number : 'Tanpa kontak')
const selectedNumber = () =>
  contacts().some((c) => c.number === activeContact) ? activeContact : status.allowedNumber || ''
const selectedContact = () => contacts().find((c) => c.number === selectedNumber())
const zone = () => status.assistant?.settings?.zone || 'Asia/Makassar'
const timeLabel = (value) =>
  value
    ? new Date(value).toLocaleString('id-ID', { timeZone: zone(), dateStyle: 'medium', timeStyle: 'short' })
    : 'Belum pasti'
function datetime(ms) {
  if (!ms) return ''
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone(),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(ms)
      .map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}
const labels = {
  ready: 'Belum dijawab',
  created: 'Dibuat',
  sending: 'Mengirim',
  unknown: 'Belum diketahui',
  rejected: 'Ditolak',
  sent: 'Diterima server',
  delivered: 'Sampai ke perangkat',
  read: 'Dibaca',
}
function picker(id) {
  const select = byId(id)
  const options = contacts().map(
    (c) => new Option(contactName(c) + (c.name ? ' · …' + c.number.slice(-4) : ''), c.number),
  )
  select.replaceChildren(...options)
  if (!options.length) select.add(new Option('Tanpa kontak · tambah di WhatsApp', ''))
  select.value = selectedNumber()
  select.disabled = !options.length
}
function buttonCopy(label, handler) {
  const b = element('button', label, 'inline-action')
  b.type = 'button'
  b.onclick = async () => {
    b.disabled = true
    try {
      await handler()
    } catch (e) {
      toast(e)
    } finally {
      b.disabled = false
    }
  }
  return b
}
function options(id, choices, chosen = []) {
  byId(id).replaceChildren(
    ...choices.map(([key, name]) => {
      const label = element('label', name, 'check')
      const box = element('input', '')
      box.type = 'checkbox'
      box.checked = chosen.includes(key)
      box.value = key
      label.prepend(box)
      return label
    }),
  )
}
const checked = (id) => Array.from(byId(id).querySelectorAll('input:checked'), (x) => x.value)
function choose(number) {
  activeContact = number
  picker('contact-choice')
  if (page === 'live') {
    byId('scope').textContent = contactName(selectedContact())
    drawLive(status.assistant)
    byId('thread-detail').scrollIntoView({ block: 'nearest' })
  } else if (page !== 'home') openPage(page)
}
byId('contact-choice').onchange = (e) => choose(e.target.value)
byId('simulation-contact').onchange = (e) => {
  activeContact = e.target.value
  byId('simulation-result').textContent = byId('simulation-via').textContent = ''
  byId('fix-sim').hidden = true
  byId('retry').click()
}
byId('simulation-dialog').addEventListener('close', () => {
  if (profile && profile.number !== selectedNumber()) openPage(page)
})
byId('menu-sim').onclick = () => {
  byId('page-menu').close()
  simulate.click()
}
byId('to-sim').onclick = () => simulate.click()
for (const [id, name] of Object.entries({
  'to-brain': 'brain',
  'quick-brain': 'brain',
  'quick-agenda': 'agenda',
  'quick-day': 'report',
  'to-style': 'style',
  'to-training': 'training',
}))
  byId(id).onclick = () => openPage(name)
byId('pause-chat').onclick = async () => {
  const c = selectedContact()
  if (!c) return
  try {
    await api('pause', { number: c.number, version: status.assistant.version, paused: !c.manual })
    await syncWhatsapp()
    toast(c.manual ? 'Chat mengikuti mode global.' : 'Chat diambil alih. Balas langsung di WhatsApp.')
  } catch (e) {
    toast(e)
  }
}
byId('inbox-search').oninput = byId('inbox-filter').onchange = () => drawLive(status.assistant)
const requestedPhotos = new Set()
function threads(state) {
  const list = byId('threads'),
    search = byId('inbox-search').value.toLowerCase(),
    filter = byId('inbox-filter').value
  const key = JSON.stringify([
    status.contacts,
    status.allowedNumber,
    status.messages,
    selectedNumber(),
    search,
    filter,
  ])
  if (list.renderKey !== key) {
    list.renderKey = key
    const matched = contacts()
      .map((c) => {
        const messages = status.messages.filter((m) => (m.number || status.allowedNumber) === c.number)
        return { ...c, messages, last: messages[0] }
      })
      .filter(
        (c) =>
          (c.number + ' ' + contactName(c) + ' ' + c.messages.map((m) => m.text).join(' '))
            .toLowerCase()
            .includes(search) &&
          (filter === 'Semua' ||
            (filter === 'Penting'
              ? c.messages.some((m) => m.important)
              : c.messages.some((m) => m.state === 'ready' && !m.parent))),
      )
      .sort((a, b) => (b.last?.timestamp || 0) - (a.last?.timestamp || 0))
    const focus = document.activeElement?.dataset.thread
    list.replaceChildren(
      ...matched.map((c) => {
        const item = buttonCopy('', () => choose(c.number))
        item.className = 'thread'
        item.dataset.thread = c.number
        item.setAttribute('aria-pressed', String(c.number === selectedNumber()))
        const avatar = element(
          'span',
          c.name
            ? c.name
                .split(/\s+/)
                .map((p) => p[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()
            : c.number.slice(-2),
          'avatar',
        )
        if (c.photo) {
          const img = new Image()
          img.src = c.photo
          img.alt = ''
          avatar.replaceChildren(img)
        } else if (
          status.connection === 'open' &&
          !requestedPhotos.has(c.number) &&
          requestedPhotos.size < 40
        ) {
          requestedPhotos.add(c.number)
          api('photo', { number: c.number }).catch(() => {})
        }
        const info = element('span', '', 'snippet')
        info.append(element('strong', contactName(c)), element('small', c.last?.text || 'Belum ada pesan'))
        const end = element('span', '', 'at')
        if (c.last?.timestamp) end.append(element('small', timeLabel(c.last.timestamp)))
        end.append(
          element(
            'small',
            c.manual
              ? 'Manual'
              : c.last
                ? (c.last.important ? 'Penting · ' : '') + labels[c.last.delivery || c.last.state]
                : c.relationship || 'Umum',
          ),
        )
        item.append(avatar, info, end)
        return item
      }),
    )
    if (!matched.length)
      list.append(
        element(
          'p',
          contacts().length ? 'Tidak ada hasil untuk filter ini.' : 'Belum ada kontak yang diizinkan.',
          'hint',
        ),
      )
    if (!contacts().length) list.append(buttonCopy('Tambah kontak', () => openPage('whatsapp')))
    if (focus)
      Array.from(list.children)
        .find((b) => b.dataset.thread === focus)
        ?.focus({ preventScroll: true })
  }
  const c = selectedContact()
  byId('thread-detail').hidden = !c
  if (!c) return
  byId('scope').textContent = contactName(c)
  byId('thread-name').textContent = contactName(c)
  byId('pause-chat').textContent = c.manual ? 'Ikuti mode global' : 'Ambil alih chat'
  byId('typing').textContent = state.typing?.includes(c.number)
    ? 'MyTwin sedang mengetik…'
    : c.manual
      ? 'Kendali manual · balas di WhatsApp'
      : (c.relationship || 'umum') +
        ' · ' +
        (state.armed ? 'Balasan otomatis aktif' : 'Balasan otomatis nonaktif')
}
async function fix(text, reply, number) {
  activeContact = number
  await openPage('training')
  if (page === 'training' && profile?.number === number) fillTraining(text, reply)
}
byId('fix-sim').onclick = () => {
  byId('simulation-dialog').close()
  fix(byId('simulation-input').value, byId('simulation-result').textContent, selectedNumber())
}
byId('compare-fix').onclick = async (event) => {
  const current = pageVersion,
    b = event.currentTarget
  const text = byId('question').value.trim(),
    correction = byId('correction').value.trim()
  if (!text || !correction) return toast('Isi pesan dan koreksi.')
  b.disabled = true
  const output = byId('after-fix')
  output.hidden = false
  output.textContent = 'Menyiapkan dua pratinjau…'
  try {
    const input = { ...scope(), text, asContact: true }
    const before = await runJob('simulate', input)
    if (current !== pageVersion) return
    const after = await runJob('simulate', { ...input, correction })
    if (current !== pageVersion) return
    byId('draft').textContent = 'Sebelum · ' + before.via + '\n' + before.result
    output.textContent = 'Sesudah · ' + after.via + '\n' + after.result
  } catch (e) {
    if (current === pageVersion) output.textContent = String(e)
  } finally {
    b.disabled = false
  }
}
async function source(id) {
  const m = await api('source', { id })
  byId('source-body').replaceChildren(
    element(
      'small',
      contactName(contacts().find((c) => c.number === m.number)) + ' · ' + timeLabel(m.timestamp),
    ),
    element('p', m.text, 'bubble'),
  )
  if (m.reply) byId('source-body').append(element('p', m.reply, 'ai-reply'))
  if (m.delivery) byId('source-body').append(element('small', labels[m.delivery]))
  byId('source-dialog').showModal()
}
function editFact(f = {}) {
  const form = byId('fact-form')
  form.hidden = false
  form.dataset.id = f.id || ''
  byId('fact-body').value = f.text || ''
  byId('fact-category').value = f.category || 'Identitas'
  byId('fact-type').value = f.type || 'Tetap'
  byId('fact-status').value = f.status || 'Aktif'
  byId('fact-expiry').value = datetime(f.expiry)
  options(
    'fact-scope',
    contacts().map((c) => [c.number, contactName(c)]),
    f.scope || [],
  )
  if (!contacts().length)
    byId('fact-scope').textContent = 'Tambahkan kontak di WhatsApp untuk membagikan fakta.'
  byId('fact-body').focus()
}
byId('new-fact').onclick = () => editFact()
byId('cancel-fact').onclick = () => {
  byId('fact-form').hidden = true
}
byId('fact-form').onsubmit = (e) => {
  e.preventDefault()
  const val = (name) => byId('fact-' + name).value
  commit('fact', {
    fact: {
      id: e.target.dataset.id,
      text: val('body'),
      category: val('category'),
      status: val('status'),
      type: val('type'),
      expiry: val('expiry'),
      scope: checked('fact-scope'),
    },
  })
}
function drawBrain(data) {
  byId('fact-form').hidden = true
  byId('fact-category').replaceChildren(...data.categories.map((n) => new Option(n, n)))
  const list = byId('facts-list')
  list.replaceChildren(
    ...data.facts.map((f) => {
      const row = element('article', '', 'bubble')
      const allowed = f.scope.map((n) => contactName(contacts().find((c) => c.number === n))).join(', ')
      const status = f.expiry && f.expiry <= Date.now() ? 'Kedaluwarsa' : f.status
      row.append(
        element('small', f.category + ' · ' + f.type + ' · ' + status),
        element('strong', f.text),
        element('p', f.source + ' · ' + timeLabel(f.updated), 'hint'),
        element(
          'p',
          'Akses · ' + (allowed || 'Privat') + (f.expiry ? ' · sampai ' + timeLabel(f.expiry) : ''),
          'hint',
        ),
        buttonCopy('Edit', () => editFact(f)),
      )
      if (f.status === 'Usulan')
        row.append(buttonCopy('Terima', () => commit('fact', { fact: { ...f, status: 'Aktif' } })))
      row.append(
        buttonCopy('Hapus', () => {
          if (confirm('Hapus fakta dan batalkan konteks turunannya?'))
            return commit('deleteFact', { id: f.id })
        }),
      )
      return row
    }),
  )
  if (!data.facts.length)
    list.append(element('p', 'Belum ada fakta. Tambahkan satu atau tinjau usulan dari pesanmu.', 'hint'))
  if (data.ownerError)
    list.prepend(element('p', 'Profil lama belum bisa dibaca. Berkas asli dipertahankan.', 'danger'))
}
function editEvent(e = {}) {
  const form = byId('event-form')
  form.hidden = false
  form.dataset.id = e.id || ''
  byId('event-title').value = e.title || ''
  byId('event-type').value = e.type || 'Agenda'
  byId('event-state').value = e.state || 'Usulan'
  byId('event-time').value = datetime(e.when)
  byId('event-alarm').value = datetime(e.remind)
  byId('event-done').checked = !!e.done
  byId('event-title').focus()
}
byId('new-event').onclick = () => editEvent()
byId('cancel-event').onclick = () => {
  byId('event-form').hidden = true
}
byId('event-form').onsubmit = (e) => {
  e.preventDefault()
  const val = (n) => byId('event-' + n).value
  commit('event', {
    event: {
      id: e.target.dataset.id,
      title: val('title'),
      type: val('type'),
      state: val('state'),
      time: val('time'),
      alarm: val('alarm'),
      done: byId('event-done').checked,
    },
  })
}
function eventCard(e, report = false) {
  const row = element('article', '', 'bubble')
  row.append(
    element(
      'small',
      e.type + ' · ' + (e.done ? 'Selesai' : e.state) + ' · Kepastian ' + e.certainty.toLowerCase(),
    ),
    element('strong', e.title),
    element(
      'p',
      timeLabel(e.when) +
        (e.conflict ? ' · Bentrok dalam rentang 1 jam atau jadwal aktif' : '') +
        (!e.when ? ' · Periksa waktu' : ' '),
      e.conflict ? 'danger' : 'hint',
    ),
  )
  if (e.remind) row.append(element('small', 'Pengingat · ' + timeLabel(e.remind)))
  if (e.source) row.append(buttonCopy('Sumber', () => source(e.source)))
  row.append(
    buttonCopy('Edit', async () => {
      if (report) await openPage('agenda')
      editEvent(e)
    }),
  )
  if (!report)
    row.append(
      buttonCopy('Hapus', () => {
        if (confirm('Hapus catatan ini?')) return commit('deleteEvent', { id: e.id })
      }),
    )
  return row
}
const reportKeys = {
  incoming: 'Pesan masuk unik',
  accepted: 'Balasan diterima server',
  important: 'Pesan penting',
  problems: 'Perlu diperiksa',
  agenda: 'Agenda',
  pending: 'Tugas terbuka',
}
function drawReport(data) {
  byId('report-date').value = data.day
  byId('date-range').textContent =
    timeLabel(data.from) +
    ' – ' +
    timeLabel(data.to - 1) +
    ' · ' +
    zone() +
    '. Status terbaru dari pesan masuk pada tanggal ini. Tugas terbuka mencakup hari sebelumnya.'
  const groups = Object.entries(reportKeys)
  metrics('day-counts', Object.fromEntries(groups.map(([key, label]) => [label, data[key].length])))
  byId('report-list').replaceChildren(
    ...groups.map(([key, label]) => {
      const group = element('details', '')
      group.append(element('summary', label + ' · ' + data[key].length))
      for (const row of data[key])
        group.append(
          row.title
            ? eventCard(row, true)
            : buttonCopy(
                timeLabel(row.at) +
                  ' · ' +
                  contactName(contacts().find((c) => c.number === row.number)) +
                  ' · ' +
                  (row.failed ? 'Gagal diproses' : labels[row.stage] || 'Masuk'),
                () => source(row.id),
              ),
        )
      if (!data[key].length) group.append(element('p', 'Tidak ada catatan.', 'hint'))
      return group
    }),
  )
}
byId('report-date').onchange = () => openPage('report')
byId('personal-settings').onsubmit = (e) => {
  e.preventDefault()
  commit('settings', {
    theme: byId('theme').value,
    zone: byId('zone').value,
    localOnly: byId('local-only').checked,
  })
}
function drawProviders({ usage, keys, connection, attempts, lastAlert }) {
  byId('diagnostic').textContent =
    'WhatsApp · ' + connection + ' · Percobaan sambung ulang ' + attempts + '\nPush terakhir · ' + lastAlert
  byId('providers').replaceChildren(
    ...[...keys, { provider: 'Ollama' }].map(({ provider, configured }) => {
      const u = usage.find((s) => s.id === provider)
      const row = element('article', '', 'bubble')
      row.append(
        element('strong', provider),
        element(
          'p',
          `${u?.total || 0} permintaan · ${u?.failed || 0} gagal` +
            (u?.until > Date.now() ? ' · Jeda hingga ' + timeLabel(u.until) : ''),
          'hint',
        ),
      )
      if (provider !== 'Ollama') {
        const input = element('input', '')
        input.type = 'password'
        input.autocomplete = 'new-password'
        input.placeholder = configured ? 'Kunci sudah disimpan' : 'Masukkan kunci API'
        input.setAttribute('aria-label', 'Kunci ' + provider)
        row.append(
          input,
          buttonCopy('Simpan kunci', () => {
            if (!input.value.trim()) return toast('Isi kunci terlebih dahulu.')
            const value = input.value.trim()
            input.value = ''
            return commit('key', { provider, value })
          }),
        )
        if (configured)
          row.append(
            buttonCopy('Hapus kunci', () => {
              if (confirm('Hapus kunci ' + provider + '?')) return commit('key', { provider, value: '' })
            }),
          )
      }
      return row
    }),
  )
}
async function loadHub(name, result, version) {
  const tools = [
    'live',
    'memory',
    'style',
    'training',
    'history',
    'analytics',
    'brain',
    'preferences',
    'modes',
  ].includes(name)
  byId('contact-tools').hidden = !tools
  if (tools) picker('contact-choice')
  if (name === 'style')
    options(
      'privacy-limits',
      (result.categories || []).map((n) => [n, n]),
      result.config.limits,
    )
  if (name === 'training') byId('after-fix').hidden = true
  if (name === 'brain' || name === 'agenda' || name === 'report') {
    byId('scope').textContent = zone()
    const data = await api({ brain: 'brain', agenda: 'events', report: 'daily' }[name], {
      date: byId('report-date').value,
    })
    if (version !== pageVersion) return
    if (name === 'brain') drawBrain(data)
    if (name === 'report') drawReport(data)
    if (name === 'agenda') {
      byId('event-form').hidden = true
      const list = byId('events-list')
      list.replaceChildren(
        ...data.sort((a, b) => Number(a.done) - Number(b.done) || a.when - b.when).map((e) => eventCard(e)),
      )
      if (!data.length)
        list.append(
          element('p', 'Belum ada catatan. Undangan dari chat yang diizinkan akan muncul di sini.', 'hint'),
        )
    }
  }
  if (name === 'system' || name === 'preferences') {
    const data = await api('providers')
    if (version !== pageVersion) return
    drawProviders(data)
    byId('theme').value = result.settings?.theme || 'system'
    byId('zone').value = zone()
    byId('local-only').checked = !!result.settings?.localOnly
    if (name === 'preferences') window.loadPush?.()
  }
}
function theme(state) {
  const pref = state?.settings?.theme || 'system'
  document.documentElement.dataset.theme =
    pref === 'system' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : pref
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => theme(status.assistant))

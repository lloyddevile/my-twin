const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { Memory } = require('./memory')
const media = require('./media')
const { readOwner, saveOwner, activity } = require('./personality')

const automaticModes = new Set(['busy', 'gaming'])

function formatReply(value) {
  const body = (typeof value === 'string' ? value : '')
    .replace(/^(?:\s*\[\s*asisten ai\s*\]\s*)+/i, '')
    .replace(/(?:\s*✦)+\s*$/, '').trim()
  return body ? body + ' ✦' : ''
}

// Run the Rust model and safety checks for local tests and live replies.
// Pass chat content through stdin, never via process arguments.
function generate(input, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.env.MYTWIN_WORKER, ['--reply'], { signal, timeout: 130000 }, (error, stdout) => {
      if (error) return reject(error)
      try { resolve(JSON.parse(stdout)) } catch (parseError) { reject(parseError) }
    })
    child.stdin.on('error', reject)
    child.stdin.end(JSON.stringify(input))
  })
}

function sleepTime(config, date = new Date()) {
  const time = date.toTimeString().slice(0, 5)
  return config.schedule && (config.start < config.end
    ? time >= config.start && time < config.end
    : time >= config.start || time < config.end)
}

class Assistant {
  constructor(app) {
    this.app = app
    this.generate = generate
    this.queue = []
    this.memory = new Memory(app.authDir)
    this.modeFile = path.join(app.authDir, 'assistant-mode.txt')
    this.seen = new Set()
    this.load()
  }

  load() {
    this.contact = this.contactFor(this.app.inbox.number)
    this.historyRequested = new Set()
    this.config = this.memory.profile(this.contact)
    this.mode = this.mode || this.readMode()
    this.notice = ''
    this.ownReplies ||= new Set()
    this.latency = null
    this.emergency = null
    this.cancel()
  }

  readMode() {
    try {
      const mode = fs.readFileSync(this.modeFile, 'utf8').trim()
      return ['available', 'busy', 'gaming', 'focus', 'sleep', 'smart'].includes(mode) ? mode : 'available'
    } catch {
      return 'available'
    }
  }

  setMode(mode) {
    this.mode = mode
    try {
      fs.writeFileSync(this.modeFile + '.tmp', mode, { mode: 0o600 })
      fs.renameSync(this.modeFile + '.tmp', this.modeFile)
    } catch {
      // Runtime behavior still follows the selected mode if persistence fails.
    }
  }

  contactFor(number) {
    return number ? this.app.sessionDir.slice(this.app.authDir.length) + ':' + number : ''
  }

  removeContact(number) {
    const contact = this.contactFor(number)
    this.queue = this.queue.filter(item => item.number !== number)
    if (this.running?.item.number === number) {
      this.running.controller.abort()
      this.running = null
    }
    if (this.contact === contact) {
      this.contact = this.contactFor(this.app.inbox.number)
      this.config = this.memory.profile(this.contact)
      this.historyRequested.delete(contact)
    }
    clearTimeout(this.timer)
    this.timer = null
    this.schedule()
  }

  cancel() {
    this.disarm()
    this.job = null
    this.version = randomUUID()
  }

  disarm() {
    for (const item of this.queue) item.reason = 'Balasan dibatalkan.'
    this.queue.length = 0
    if (this.running) {
      const { controller, item } = this.running
      if (item.state === 'ready') item.reason = 'Balasan dibatalkan.'
      controller.abort()
      this.running = null
    }
    clearTimeout(this.timer)
    this.timer = null
    this.armedAt = null
  }

  get armed() {
    return this.armedAt !== null
  }

  syncMode() {
    const mode = sleepTime(this.config) ? 'sleep' :
      this.mode === 'smart' ? activity(this.config) : this.mode
    const enabled = automaticModes.has(mode) && !this.emergency &&
      this.app.connection === 'open' && this.app.inbox.numbers.length > 0 &&
      !this.app.inbox.numbers.some(number => this.app.isOwner(number))
    if (enabled && !this.armed) this.armedAt = Math.floor(Date.now() / 1000) * 1000
    if (!enabled && this.armed) this.disarm()
    return mode
  }

  effective() {
    return this.syncMode()
  }

  status() {
    const mode = this.effective()
    return { mode, base: this.mode, scheduled: mode !== this.mode, armed: this.armed,
      queued: this.queue.length, processing: Boolean(this.running), emergency: this.emergency,
      relationship: this.config.relationship,
      preview: 'Pesan teks baru memakai Gemini → Grok/xAI → Ollama secara berurutan. Tidak ada templat balasan.',
      memory: this.config.memory, model: this.config.model,
      notice: this.notice, latency: this.latency, version: this.version }
  }

  alert(text, important = false) {
    this.notice = text
    if (this.config.notify && (important || !['focus', 'sleep'].includes(this.effective()))) {
      execFile('notify-send', ['-a', 'MyTwin', 'MyTwin', text], { timeout: 4000 }, () => {})
    }
  }

  receive(item) {
    const contact = this.contactFor(item.number)
    const config = this.memory.profile(contact)
    item.contact = contact
    item.config = config
    const key = contact + '/' + item.key.id
    if (this.seen.has(key)) {
      item.reason = 'Pesan sudah pernah diterima.'
      return
    }
    this.seen.add(key)
    if (this.seen.size > 2048) this.seen.delete(this.seen.values().next().value)
    this.memory.add(contact, item.key.id, 'kontak', item.text)
    const socket = this.app.socket
    if (config.memory && !this.historyRequested.has(contact) && socket?.fetchMessageHistory &&
        Number.isFinite(item.timestamp) && !item.kind && Date.now() - item.timestamp < 60000) {
      this.historyRequested.add(contact)
      Promise.resolve().then(() => {
        if (socket === this.app.socket && config.memory) {
          return socket.fetchMessageHistory(100, item.key, item.timestamp)
        }
      }).catch(() => {
        if (socket === this.app.socket) {
          this.notice = 'Riwayat lama belum tersedia. AI memakai konteks lokal.'
        }
      })
    }
    const mode = this.effective()
    const lower = item.text.toLowerCase()
    const keywords = ['darurat', 'urgent', ...(config.keywords || '').split(',')]
    item.important = keywords.some(word => word.trim() && lower.includes(word.trim().toLowerCase()))
    if (item.important) this.alert('Ada pesan penting di MyTwin.', true)
    else if (mode === 'available' && !this.notice) this.alert('Ada pesan baru di MyTwin.')
    if (!this.armed || !automaticModes.has(mode)) {
      item.reason = 'AI belum aktif saat pesan diterima.'
      return
    }
    if (item.kind || item.text.includes('[Asisten AI]') || item.text.trimEnd().endsWith(' ✦')) {
      item.reason = 'Media atau pesan dari AI perlu ditangani sendiri.'
      return
    }
    item.reason = 'Menunggu giliran AI…'
    this.queue.push(item)
    this.schedule()
  }

  schedule() {
    if (!this.armed || this.running || this.timer || !this.queue.length) return
    const wait = Math.max(500, (this.queue[0]?.config?.seconds ?? this.config.seconds) * 1000)
    this.timer = setTimeout(() => {
      this.timer = null
      this.respond()
    }, wait)
    this.timer.unref()
  }

  async respond() {
    const mode = this.effective()
    if (!this.armed || !automaticModes.has(mode)) return
    const item = this.queue.shift()
    const { inbox, socket } = this.app
    const contact = item.contact || this.contactFor(item.number)
    const config = item.config || this.memory.profile(contact)
    const version = this.version
    const controller = new AbortController()
    this.running = { controller, item }
    const current = () => this.effective() === mode && this.armed &&
      !controller.signal.aborted && version === this.version &&
      this.app.connection === 'open' && socket === this.app.socket &&
      !this.app.isOwner(item.number) && inbox.messages.includes(item)
    try {
      if (!current()) return
      item.reason = 'AI sedang menjawab…'
      const started = Date.now()
      const result = await this.generate({
        text: item.text, config, mode, autoSend: true,
        context: this.memory.context(contact, item.key.id)
      }, controller.signal)
      if (!current()) return
      this.latency = Date.now() - started
      const reply = formatReply(result.reply)
      if (result.error || !reply) {
        item.reason = result.error || 'Jawaban perlu ditangani sendiri.'
        this.alert(item.reason, true)
        return
      }
      item.sendMessageId = this.app.baileys.generateMessageIDV2(socket.user?.id)
      this.ownReplies.add(item.sendMessageId)
      if (this.ownReplies.size > 256) this.ownReplies.delete(this.ownReplies.values().next().value)
      this.notice = ''
      await inbox.send(item, reply, socket)
      if (current()) this.memory.add(contact, 'out:' + item.key.id, 'otomatis', reply)
    } catch {
      if (!current()) return
      if (item.state === 'unknown') {
        // A rejected/timeout send can still have reached WhatsApp. Keep the
        // user's automatic mode armed for future messages, but never retry
        // this one automatically because that could create a duplicate.
        this.notice = item.reason
        this.alert(item.reason, true)
      } else if (item.state === 'sent') {
        this.notice = 'Terkirim, tetapi riwayat gagal disimpan.'
      } else {
        item.reason = 'AI gagal menjawab. Periksa provider dan koneksi server.'
        this.alert(item.reason, true)
      }
    } finally {
      if (this.running?.controller === controller) {
        this.running = null
        this.schedule()
      }
    }
  }

  owner(item) {
    const text = item.message?.conversation || item.message?.extendedTextMessage?.text
    if (!this.app.inbox.hasNumber(item.number)) return
    if (this.ownReplies.has(item.key?.id)) return
    // Protocol updates and delivery notifications are not manual replies.
    if (!text && !['audio', 'video', 'image', 'document', 'sticker', 'location', 'contact']
      .some(kind => item.message?.[kind + 'Message'])) return
    this.disarm()
    this.job = null
    this.setMode('available')
    this.version = randomUUID()
    this.notice = 'Balasan dari perangkatmu terdeteksi. Kendali manual aktif.'
    if (text && item.key.id) this.memory.add(this.contactFor(item.number), item.key.id, 'pemilik', text)
  }

  async process(job, id, sample) {
    try {
      if (sample !== undefined) {
        const result = await this.generate({ text: sample, config: this.config, preview: !job.asContact,
          mode: this.mode === 'gaming' ? 'gaming' : 'busy' })
        job.result = formatReply(result.reply)
        job.error = result.error
      } else if (id) {
        const item = this.app.inbox.source(id)
        const config = item.config || this.memory.profile(this.contactFor(item.number))
        if (!item.kind) throw new Error('Pilih media.')
        const raw = await media.analyze(item, this.app.baileys, config.vision)
        if (job !== this.job) return
        const text = item.kind === 'audio' ? raw : await media.describe(raw, config.model)
        if (job !== this.job || this.app.inbox.source(id) !== item) return
        item.analysis = text
        item.raw = raw
        item.text = [item.caption, text].filter(Boolean).join('\n')
        job.result = item.text
      } else {
        if (!this.config.memory) throw new Error('Aktifkan memori dengan persetujuan kontak.')
        this.memory.prune()
        const rows = this.memory.rows(this.contact, 24)
        if (!rows.length) throw new Error('Belum ada riwayat untuk diringkas.')
        const text = await media.summarize(this.config.model, rows)
        if (job !== this.job) return
        job.oldest = rows[0].at
        job.result = text
      }
    } catch (error) {
      job.error = error.message.startsWith('Command failed') ? 'Pemrosesan media gagal.' : error.message.slice(0, 160)
    }
    job.done = true
  }

  handle({ op, data = {} }) {
    const { inbox, connection } = this.app
    switch (op) {
      case 'raw': {
        const item = inbox.source(data.id)
        if (!item.raw) throw new Error('Hasil media tidak tersedia.')
        return item.raw
      }
      case 'monitor': return media.monitor()
      case 'owner': return readOwner()
      case 'speak': return media.speak(data.text)
      case 'profile': return { config: this.config, number: inbox.number, ...this.status() }
      case 'history':
        this.memory.prune()
        return { number: inbox.number, rows: this.memory.rows(this.contact, 100, data.before),
          summary: this.memory.summary(this.contact), stats: this.memory.stats(this.contact) }
      case 'mode':
        if (data.number !== inbox.number || data.version !== this.version) throw new Error('Sesi berubah.')
        if (this.emergency) throw new Error('Tinjau pesan penting dan ambil alih dulu.')
        if ((automaticModes.has(data.mode) || data.mode === 'smart') &&
            (!inbox.numbers.length || inbox.numbers.some(number => this.app.isOwner(number)))) {
          throw new Error('Tambahkan nomor kontak lain di Kelola WhatsApp.')
        }
        if (!['available', 'busy', 'gaming', 'focus', 'sleep', 'smart'].includes(data.mode)) throw new Error('Mode tidak valid.')
        this.cancel()
        this.setMode(data.mode)
        this.notice = ''
        return this.status()
      case 'takeover':
        if (this.emergency && data.emergency !== this.emergency.id) throw new Error('Ada pesan penting baru. Periksa kembali.')
        this.emergency = null
        this.setMode('available')
        this.cancel()
        this.notice = ''
        return this.status()
      case 'job':
        if (!this.job || this.job.id !== data.job) throw new Error('Proses dibatalkan.')
        return this.job
    }
    const scopeNumber = op === 'analyze' && data.id ? inbox.source(data.id).number : inbox.number
    if (data.version !== this.version || data.number !== scopeNumber || !inbox.hasNumber(data.number)) {
      throw new Error('Sesi berubah. Buka ulang halaman.')
    }
    switch (op) {
      case 'saveOwner':
        saveOwner(data)
        this.cancel()
        return this.status()
      case 'review':
        if (!this.config.memory || !this.job?.oldest || this.job.id !== data.job ||
            typeof data.text !== 'string' || !data.text.trim() || data.text.length > 700) {
          throw new Error('Buat dan periksa ringkasan terlebih dahulu.')
        }
        this.memory.setSummary(this.contact, data.text.trim(), this.job.oldest)
        this.cancel()
        return this.status()
      case 'save':
        if (!this.config.memory) this.historyRequested.delete(this.contact)
        const next = this.memory.save(this.contact, data.config)
        if (this.mode === 'smart' && ['period', 'from', 'until', 'activity'].some(k => next[k] !== this.config[k])) {
          this.setMode('available')
        }
        this.config = next
        this.cancel()
        return this.status()
      case 'clear':
        this.cancel()
        this.memory.clear(data.all === true ? null : this.contact)
        return this.status()
      case 'simulate':
      case 'analyze':
      case 'summary': {
        if (this.job && !this.job.done) throw new Error('Tunggu proses sebelumnya.')
        if (op === 'analyze' && !data.id) throw new Error('Pilih media.')
        if (op === 'simulate' && (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 2000)) {
          throw new Error('Isi pesan simulasi.')
        }
        this.job = { id: randomUUID(), done: false, asContact: data.asContact === true }
        this.process(this.job, op === 'analyze' ? data.id : null, op === 'simulate' ? data.text : undefined)
        return this.job.id
      }
      default: throw new Error('Perintah tidak dikenal.')
    }
  }
}
module.exports = { Assistant, sleepTime }

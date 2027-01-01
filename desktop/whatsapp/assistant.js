const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { Memory } = require('./memory')
const media = require('./media')
const { readOwner, saveOwner } = require('./personality')

const { Knowledge, localMode, blocked, categories } = require('./knowledge')
const { Journal, important } = require('./journal')
const { providerSettings, configFile } = require('./providers')
const { guard, previewReply } = require('./policy')
const automaticModes = new Set(['busy', 'gaming', 'meeting', 'class', 'coding', 'travel'])
const modes = [...automaticModes, 'available', 'focus', 'sleep', 'smart']

function formatReply(value) {
  const body = (typeof value === 'string' ? value : '')
    .replace(/^(?:\s*\[\s*asisten ai\s*\]\s*)+/i, '')
    .replace(/✦/g, '')
    .trim()
  return body ? body + ' ✦' : ''
}

// Run the Rust model and safety checks for local tests and live replies.
// Pass chat content through stdin, never via process arguments.
function generate(input, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.env.MYTWIN_WORKER,
      ['--reply'],
      { signal, timeout: 185000, env: { ...process.env, MYTWIN_PROVIDER_FILE: configFile(this.app) } },
      (error, stdout) => {
        if (error) return reject(error)
        try {
          resolve(JSON.parse(stdout))
        } catch (parseError) {
          reject(parseError)
        }
      },
    )
    child.stdin.on('error', reject)
    child.stdin.end(JSON.stringify(input))
  })
}

function sleepTime(config, date = new Date()) {
  const time = date.toTimeString().slice(0, 5)
  return (
    config.schedule &&
    (config.start < config.end
      ? time >= config.start && time < config.end
      : time >= config.start || time < config.end)
  )
}

class Assistant {
  constructor(app) {
    this.app = app
    this.generate = generate
    this.queue = []
    this.memory = new Memory(app.authDir)
    this.modeFile = path.join(app.authDir, 'assistant-mode.txt')
    this.timers = new Map()
    this.work = new Map()
    this.load()
  }

  load() {
    this.contact = this.contactFor(this.app.inbox.number)
    this.historyRequested = new Set()
    this.config = this.memory.profile(this.contact)
    this.k = new Knowledge(this.memory, this.app.sessionDir.slice(this.app.authDir.length))
    this.journal = new Journal(this.k, this.app.inbox)
    this.app.inbox.onDelivery = (id, stage) => this.journal.receipt(id, stage)
    this.plan = this.k.get('plan', 'main') || this.config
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
      return modes.includes(mode) ? mode : 'available'
    } catch {
      return 'available'
    }
  }

  setMode(mode) {
    this.mode = mode
    if (this.k) this.k.configure({ manualUntil: 0, takeover: false })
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

  get timer() {
    return this.timers.values().next().value || null
  }

  paused(number) {
    return !!this.k.get('manual', number)?.paused
  }

  stopContact(number) {
    const run = this.work.get(number)
    if (run) {
      run.controller.abort()
      for (const part of run.items) if (part.state === 'ready') part.reason = 'Balasan dibatalkan.'
      this.work.delete(number)
    }
    clearTimeout(this.timers.get(number))
    this.timers.delete(number)
    this.queue = this.queue.filter((item) => {
      if (item.number !== number) return true
      item.reason = 'Balasan dibatalkan.'
      return false
    })
    if (this.job?.number === number) {
      this.job.controller?.abort()
      this.job = null
    }
  }

  revoke(number) {
    this.stopContact(number)
    this.k.invalidate(number)
    for (const f of this.k.list('fact'))
      if (f.scope.includes(number)) this.k.put('fact', { ...f, scope: f.scope.filter((n) => n !== number) })
    for (const e of this.k.list('event')) if (e.auto && e.number === number) this.k.remove('event', e.id)
    for (const f of this.k.list('fact'))
      if (f.number === number && f.status === 'Usulan') this.k.remove('fact', f.id)
    this.k.remove('manual', number)
    this.app.photos?.delete(number)
    this.app.names?.delete(number)
    this.version = randomUUID()
  }

  removeContact(number) {
    const contact = this.contactFor(number)
    this.stopContact(number)
    this.historyRequested.delete(contact)
    if (this.contact === contact) {
      this.contact = this.contactFor(this.app.inbox.number)
      this.config = this.memory.profile(this.contact)
    }
  }

  cancel() {
    this.disarm()
    this.job?.controller?.abort()
    this.job = null
    this.version = randomUUID()
  }

  disarm() {
    for (const number of new Set([
      ...this.work.keys(),
      ...this.timers.keys(),
      ...this.queue.map((i) => i.number),
    ]))
      this.stopContact(number)
    this.armedAt = null
  }

  get armed() {
    return this.armedAt !== null
  }

  syncMode() {
    this.clock = localMode(this.mode, this.plan, this.k.settings)
    const mode = this.clock.mode
    const enabled =
      automaticModes.has(mode) &&
      !this.emergency &&
      this.app.connection === 'open' &&
      this.app.inbox.numbers.length > 0 &&
      !this.app.inbox.numbers.some((number) => this.app.isOwner(number))
    if (enabled && !this.armed) this.armedAt = Math.floor(Date.now() / 1000) * 1000
    if (!enabled && this.armed) this.disarm()
    return mode
  }

  effective() {
    return this.syncMode()
  }

  status() {
    const mode = this.effective()
    return {
      mode,
      base: this.mode,
      scheduled: mode !== this.mode,
      armed: this.armed,
      queued: this.queue.length,
      processing: this.work.size > 0,
      typing: [...this.work].filter(([, v]) => v.generating).map(([number]) => number),
      settings: this.k.settings,
      why: this.clock.why,
      ends: this.clock.ends,
      latestAlert: this.k.list('notice')[0] || null,
      emergency: this.emergency,
      relationship: this.config.relationship,
      preview: 'Pesan teks baru memakai Gemini → Groq → Ollama. Mode lokal hanya memakai Ollama.',
      memory: this.config.memory,
      model: this.config.model,
      notice: this.notice,
      latency: this.latency,
      version: this.version,
    }
  }

  alert(text, important = false, config = this.config) {
    this.notice = text
    if (!this.app.push && config.notify && (important || !['focus', 'sleep'].includes(this.effective()))) {
      execFile(
        'notify-send',
        ['-a', 'MyTwin', 'MyTwin', 'Ada pembaruan di MyTwin.'],
        { timeout: 4000 },
        () => {},
      )
    }
  }

  receive(item) {
    const contact = this.contactFor(item.number)
    const config = this.memory.profile(contact)
    item.contact = contact
    if (!Number.isFinite(item.timestamp)) item.timestamp = Date.now()
    item.important = important(item.text, config.keywords)
    if (!this.journal.add(item)) return false
    this.memory.add(contact, item.key.id, 'kontak', item.text)
    const socket = this.app.socket
    if (
      config.memory &&
      !this.historyRequested.has(contact) &&
      socket?.fetchMessageHistory &&
      Number.isFinite(item.timestamp) &&
      !item.kind &&
      Date.now() - item.timestamp < 60000
    ) {
      this.historyRequested.add(contact)
      Promise.resolve()
        .then(() => {
          if (
            socket === this.app.socket &&
            this.app.inbox.hasNumber(item.number) &&
            this.memory.profile(contact).memory
          ) {
            return socket.fetchMessageHistory(100, item.key, item.timestamp)
          }
        })
        .catch(() => {
          if (socket === this.app.socket) {
            this.notice = 'Riwayat lama belum tersedia. AI memakai konteks lokal.'
          }
        })
    }
    const mode = this.effective()
    const pending = this.queue.filter((i) => i.number === item.number)
    if (!item.kind) this.journal.suggest([...pending, item])
    if (item.important && !pending.some((p) => p.important)) this.notify('important', item.id, config)
    else if (mode === 'available' && !this.notice) this.alert('Ada pesan baru di MyTwin.', false, config)
    if (!this.armed || !automaticModes.has(mode) || this.paused(item.number)) {
      item.reason = 'Kendali manual saat pesan diterima.'
      return
    }
    if (item.kind || item.text.includes('[Asisten AI]') || item.text.trimEnd().endsWith(' ✦')) {
      item.reason = 'Media atau pesan dari AI perlu ditangani sendiri.'
      return
    }
    item.reason = 'Menunggu giliran AI…'
    this.queue.push(item)
    this.schedule(item.number)
  }

  notify(kind, id, config) {
    if (this.k.get('notice', id)) return
    const k = this.k
    const tag = require('./push').notificationTag(id)
    const n = k.put('notice', { id, tag, kind, push: 'Tidak aktif', notify: config.notify })
    const text = kind === 'important' ? 'Ada pesan penting di MyTwin.' : 'Ada pengingat di MyTwin.'
    this.notice = text
    if (!config.notify) return
    this.app.notifyAndroid?.(tag, kind)
    this.alert(text, true, config)
    if (this.app.push)
      this.app.push
        .send(id)
        .then((push) => k.put('notice', { ...n, push }))
        .catch(() => {})
  }

  reminders() {
    this.k.expire()
    for (const e of this.k.list('event'))
      if (e.remind && !e.done && !e.reminded && e.remind <= Date.now()) {
        this.k.put('event', { ...e, reminded: true })
        this.notify(
          'reminder',
          e.id + '-' + e.remind,
          e.number ? this.memory.profile(this.contactFor(e.number)) : this.config,
        )
      }
  }

  // A fixed window from the first fragment guarantees bounded latency.
  schedule(number) {
    if (
      !this.armed ||
      this.work.has(number) ||
      this.timers.has(number) ||
      !this.queue.some((i) => i.number === number)
    )
      return
    const timer = setTimeout(
      () => {
        this.timers.delete(number)
        this.respond(number).catch(() => {
          this.notice = 'Gagal memproses pesan.'
        })
      },
      this.memory.profile(this.contactFor(number)).seconds * 1000,
    )
    timer.unref()
    this.timers.set(number, timer)
  }

  async answer(input, signal, simulation = false) {
    const direct = guard(input)
    if (direct) return { reply: direct, via: 'Aturan keamanan' }
    const result = await this.generate(input, signal)
    if (signal?.aborted) return {}
    this.k.record(result.attempts)
    if (result.error && simulation)
      return { reply: previewReply(input), via: 'Pratinjau lokal berbasis aturan · penyedia gagal' }
    const reply = result.reply ? guard(input, result.reply) : undefined
    const provider = result.attempts?.find((a) => a.ok)?.provider
    const adjusted = reply && formatReply(reply) !== formatReply(result.reply)
    return {
      ...result,
      via: adjusted ? (provider || 'Model') + ' · disesuaikan oleh aturan' : provider,
      reply,
    }
  }

  async respond(number) {
    const mode = this.effective()
    if (!this.armed || !automaticModes.has(mode) || this.paused(number)) return
    const items = []
    let length = 0
    this.queue = this.queue.filter((m) => {
      if (m.number !== number || length >= 4000) return true
      items.push(m)
      length += m.text.length + 1
      return false
    })
    if (!items.length) return
    const item = items.at(-1)
    const { inbox, socket } = this.app
    const contact = item.contact
    const controller = new AbortController()
    const run = { items, controller, generating: true }
    this.work.set(number, run)
    const current = () =>
      !controller.signal.aborted &&
      this.effective() === mode &&
      this.armed &&
      this.app.connection === 'open' &&
      socket === this.app.socket &&
      inbox.hasNumber(number) &&
      !this.paused(number) &&
      !this.app.isOwner(number) &&
      inbox.messages.includes(item)
    try {
      if (!current()) return
      for (const part of items) part.reason = 'AI sedang menjawab…'
      const started = Date.now()
      const input = () =>
        this.k.input(contact, number, items.map((i) => i.text).join('\n'), items[0].key.id, mode, {
          autoSend: true,
        })
      const request = input()
      const result = await this.answer(request, controller.signal)
      run.generating = false
      if (!current()) return
      if (input().config.facts !== request.config.facts) {
        item.reason = 'Izin atau masa berlaku fakta berubah.'
        return
      }
      this.latency = Date.now() - started
      const reply = formatReply(result.reply)
      if (result.error || !reply) {
        item.reason = result.error || 'Jawaban perlu ditangani sendiri.'
        this.journal.failed(item)
        this.alert(item.reason, true)
        return
      }
      item.sendMessageId = this.app.baileys.generateMessageIDV2(socket.user?.id)
      this.journal.intent(item, items)
      this.ownReplies.add(item.sendMessageId)
      if (this.ownReplies.size > 256) this.ownReplies.delete(this.ownReplies.values().next().value)
      this.notice = ''
      await inbox.send(item, reply, socket)
      if (current()) this.memory.add(contact, 'out:' + item.key.id, 'otomatis', reply)
    } catch {
      if (!current()) return
      if (item.state === 'ready') {
        this.journal.failed(item)
        item.reason = 'AI gagal menjawab. Periksa penyedia dan koneksi server.'
      }
      this.alert(item.reason, true)
    } finally {
      if (this.work.get(number) === run) {
        this.work.delete(number)
        this.schedule(number)
      }
    }
  }

  owner(item) {
    const text = item.message?.conversation || item.message?.extendedTextMessage?.text
    if (!this.app.inbox.hasNumber(item.number)) return
    if (
      !item.key?.id ||
      this.ownReplies.has(item.key?.id) ||
      this.journal.has(item.key?.id) ||
      text?.endsWith(' ✦')
    )
      return
    // Protocol updates and delivery notifications are not manual replies.
    if (
      !text &&
      !['audio', 'video', 'image', 'document', 'sticker', 'location', 'contact'].some(
        (kind) => item.message?.[kind + 'Message'],
      )
    )
      return
    if (this.app.inbox.numbers.length === 1) {
      this.cancel()
      this.setMode('available')
      this.k.configure({ takeover: true })
    } else {
      this.stopContact(item.number)
      this.k.put('manual', { id: item.number, paused: true })
    }
    this.notice = 'Balasan dari perangkatmu terdeteksi. Kendali manual aktif.'
    const contact = this.contactFor(item.number)
    if (text && item.key.id && this.memory.profile(contact).memory) {
      this.memory.add(contact, item.key.id, 'pemilik', text)
      if (this.memory.profile(contact).learn) this.k.suggest(item.number, text, item.key.id)
    }
  }

  async process(job, id, sample) {
    try {
      if (sample !== undefined) {
        const input = this.k.input(job.contact, job.number, sample, null, this.effective())
        if (job.correction && job.config.memory)
          input.config.corrections = [{ prompt: input.text, answer: job.correction }]
        const result = await this.answer(input, job.controller.signal, true)
        job.result = formatReply(result.reply)
        job.via = result.via
        job.error = result.error
      } else if (id) {
        const item = this.app.inbox.source(id)
        const config = this.memory.profile(this.contactFor(item.number))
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
        if (!job.config.memory) throw new Error('Aktifkan memori dengan persetujuan kontak.')
        this.memory.prune()
        const rows = this.memory
          .rows(job.contact, 24)
          .filter((r) => r.role !== 'otomatis' && r.at > (this.k.get('cutoff', job.contact)?.updated || 0))
        if (!rows.length) throw new Error('Belum ada riwayat untuk diringkas.')
        const text = await media.summarize(job.config.model, rows)
        if (job !== this.job) return
        job.oldest = rows[0].at
        job.result = text
      }
    } catch (error) {
      job.error = error.message.startsWith('Belum ada riwayat')
        ? error.message
        : 'Pemrosesan gagal. Periksa model dan alat lokal.'
    }
    job.done = true
  }

  handle({ op, data = {} }) {
    const { inbox } = this.app
    const number = data.number ?? inbox.number
    if (number && !inbox.hasNumber(number)) throw Error('Kontak tidak lagi diizinkan.')
    const contact = this.contactFor(number)
    const config = this.memory.profile(contact)
    const planKeys = ['activity', 'period', 'from', 'until', 'schedule', 'start', 'end']
    const plan = Object.fromEntries(planKeys.map((k) => [k, this.plan[k]]))
    switch (op) {
      case 'raw': {
        const item = inbox.source(data.id)
        if (!item.raw) throw new Error('Hasil media tidak tersedia.')
        return item.raw
      }
      case 'monitor':
        return media.monitor()
      case 'owner':
        return readOwner()
      case 'speak':
        return media.speak(data.text)
      case 'profile':
        return {
          config: { ...config, ...plan },
          number,
          ...this.status(),
          relationship: config.relationship,
          categories,
          manual: number ? this.paused(number) : false,
        }
      case 'brain':
        this.k.expire()
        return { facts: this.k.list('fact'), categories, ownerError: this.k.ownerError }
      case 'photo':
        return this.app.photo(number)
      case 'events':
        return this.journal.events(this.plan)
      case 'daily':
        return this.journal.summary(data.date, this.plan)
      case 'source':
        return this.journal.source(data.id)
      case 'providers':
        return {
          keys: providerSettings(this.app),
          usage: this.k.list('usage'),
          connection: this.app.connection,
          attempts: this.app.attempt,
          lastAlert: this.k.list('notice')[0]?.push || 'Belum ada notifikasi',
        }
      case 'push':
        return this.app.push?.handle(data)
      case 'history':
        this.k.expire()
        this.memory.prune()
        return {
          number,
          rows: this.memory.rows(contact, 100, data.before),
          summary: this.memory.summary(contact),
          stats: this.memory.stats(contact, this.k.settings.zone),
        }
      case 'mode':
        if (data.version !== this.version) throw new Error('Sesi berubah.')
        if (this.emergency) throw new Error('Tinjau pesan penting dan ambil alih dulu.')
        if (
          (automaticModes.has(data.mode) || data.mode === 'smart') &&
          (!inbox.numbers.length || inbox.numbers.some((number) => this.app.isOwner(number)))
        ) {
          throw new Error('Tambahkan nomor kontak lain di Kelola WhatsApp.')
        }
        if (!modes.includes(data.mode)) throw new Error('Mode tidak valid.')
        this.cancel()
        this.setMode(data.mode)
        if ([15, 30, 60, 120, 240].includes(data.minutes))
          this.k.configure({ manualUntil: Date.now() + data.minutes * 60000 })
        this.notice = ''
        return this.status()
      case 'dismiss':
        this.notice = ''
        return this.status()
      case 'takeover':
        if (this.emergency && data.emergency !== this.emergency.id)
          throw new Error('Ada pesan penting baru. Periksa kembali.')
        this.emergency = null
        this.setMode('available')
        this.k.configure({ takeover: true })
        this.cancel()
        this.notice = ''
        return this.status()
      case 'job':
        if (!this.job || this.job.id !== data.job) throw new Error('Proses dibatalkan.')
        return {
          id: this.job.id,
          done: this.job.done,
          error: this.job.error,
          result: this.job.result,
          via: this.job.via,
        }
    }
    if (data.version !== this.version || (op === 'analyze' && inbox.source(data.id).number !== number)) {
      throw new Error('Sesi berubah. Buka ulang halaman.')
    }
    switch (op) {
      case 'pause':
        if (!number || typeof data.paused !== 'boolean') throw Error('Pilih kontak.')
        this.stopContact(number)
        this.k.put('manual', { id: number, paused: data.paused })
        return this.status()
      case 'fact':
      case 'deleteFact':
        if (op === 'fact') this.k.saveFact(data.fact, inbox.numbers)
        else this.k.remove('fact', data.id)
        this.k.invalidate()
        this.cancel()
        return this.status()
      case 'event':
      case 'deleteEvent':
        if (op === 'event') this.journal.save(data.event)
        else this.k.remove('event', data.id)
        return this.status()
      case 'settings':
        this.k.configure({ theme: data.theme, zone: data.zone, localOnly: data.localOnly })
        this.cancel()
        return this.status()
      case 'key':
        providerSettings(this.app, data)
        this.cancel()
        return this.status()
      case 'saveOwner':
        saveOwner(data)
        this.k.importOwner(readOwner().owner, true)
        this.k.invalidate()
        this.cancel()
        return this.status()
      case 'review':
        if (
          !config.memory ||
          !this.job?.oldest ||
          this.job.contact !== contact ||
          this.job.id !== data.job ||
          typeof data.text !== 'string' ||
          !data.text.trim() ||
          data.text.length > 700
        ) {
          throw new Error('Buat dan periksa ringkasan terlebih dahulu.')
        }
        this.memory.setSummary(contact, data.text.trim(), this.job.oldest)
        this.cancel()
        return this.status()
      case 'save':
        if (!config.memory) this.historyRequested.delete(contact)
        const next = this.memory.save(contact, data.config)
        if (planKeys.some((k) => next[k] !== plan[k])) {
          this.plan = this.k.put('plan', {
            id: 'main',
            ...Object.fromEntries(planKeys.map((k) => [k, next[k]])),
          })
          this.cancel()
        } else {
          this.stopContact(number)
          this.version = randomUUID()
        }
        if (!next.memory) {
          for (const e of this.k.list('event'))
            if (e.auto && e.number === number) this.k.remove('event', e.id)
          for (const f of this.k.list('fact'))
            if (f.number === number && f.status === 'Usulan') this.k.remove('fact', f.id)
        }
        if (
          !next.memory ||
          next.learn !== config.learn ||
          next.facts !== config.facts ||
          JSON.stringify(next.limits) !== JSON.stringify(config.limits)
        )
          this.k.invalidate(number)
        if (this.contact === contact) this.config = next
        return this.status()
      case 'clear':
        this.cancel()
        const targets =
          data.all === true
            ? [
                ...new Set([
                  ...inbox.numbers,
                  ...this.memory.db
                    .prepare('SELECT contact FROM profiles UNION SELECT contact FROM history')
                    .all()
                    .filter((r) => r.contact.split(':')[0] === this.k.account)
                    .map((r) => r.contact.split(':')[1])
                    .filter(Boolean),
                ]),
              ]
            : [number]
        for (const target of targets) {
          this.memory.clear(this.contactFor(target))
          this.k.invalidate(target)
          for (const f of this.k.list('fact'))
            if (f.number === target && f.status === 'Usulan') this.k.remove('fact', f.id)
          for (const e of this.k.list('event'))
            if (e.number === target && e.auto) this.k.remove('event', e.id)
        }
        inbox.messages = inbox.messages.filter((m) => !targets.includes(m.number))
        return this.status()
      case 'simulate':
      case 'analyze':
      case 'summary': {
        if (this.job && !this.job.done) throw new Error('Tunggu proses sebelumnya.')
        if (op === 'analyze' && !data.id) throw new Error('Pilih media.')
        if (
          op === 'simulate' &&
          (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 2000)
        ) {
          throw new Error('Isi pesan simulasi.')
        }
        if (
          data.correction &&
          (typeof data.correction !== 'string' ||
            data.correction.length > 240 ||
            !config.memory ||
            blocked(data.correction))
        )
          throw Error('Periksa koreksi dan aktifkan memori.')
        this.job = {
          id: randomUUID(),
          done: false,
          controller: new AbortController(),
          contact,
          number,
          config,
          correction: data.correction,
        }
        this.process(this.job, op === 'analyze' ? data.id : null, op === 'simulate' ? data.text : undefined)
        return this.job.id
      }
      default:
        throw new Error('Perintah tidak dikenal.')
    }
  }
}
module.exports = { Assistant, sleepTime }

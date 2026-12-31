const fs = require('node:fs')
const path = require('node:path')
const { Socket } = require('node:net')
const { createInterface } = require('node:readline')
const { randomUUID } = require('node:crypto')
const { Assistant } = require('./assistant')
const { Inbox, validNumber } = require('./inbox')

const selfError = 'Ini nomor akun yang login. Masukkan nomor orang yang mengirim pesan ke akun ini.'

class WhatsApp {
  constructor(authDir, baileys, qr) {
    this.authDir = authDir
    this.baileys = baileys
    this.qr = qr
    this.allowedFile = path.join(authDir, 'allowed-number.txt')
    this.sessionFile = path.join(authDir, 'active-session.txt')
    this.sessionDir = authDir
    if (fs.existsSync(this.sessionFile)) {
      const name = fs.readFileSync(this.sessionFile, 'utf8').trim()
      if (!/^session-[a-zA-Z0-9]{6}$/.test(name)) throw new Error('Folder sesi tidak valid.')
      this.sessionDir = path.join(authDir, name)
    }
    this.inbox = new Inbox(fs.existsSync(this.allowedFile)
      ? fs.readFileSync(this.allowedFile, 'utf8').trim() : '')
    this.connection = 'idle'
    this.qrDataUrl = ''
    this.attempt = 0
    this.generation = 0
    this.saving = Promise.resolve()
    this.drafts = new Map()
    this.assistant = new Assistant(this)
  }

  restore() {
    if (this.connection !== 'idle' || !this.inbox.number) return
    if (fs.existsSync(path.join(this.sessionDir, 'logged-out'))) {
      this.connection = 'loggedOut'
      return
    }
    const file = path.join(this.sessionDir, 'creds.json')
    if (!fs.existsSync(file)) return
    try {
      // Baileys can write credentials before the first QR has been scanned.
      const { me } = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (typeof me?.id === 'string' && me.id.trim()) this.connect()
    } catch {
      // Preserve unreadable credentials and let the user explicitly re-pair.
      this.connection = 'loggedOut'
    }
  }

  isOwner(number) {
    const jid = this.socket?.user?.id
    return typeof jid === 'string' && jid.endsWith('@s.whatsapp.net') &&
      jid.split('@')[0].split(':')[0] === number
  }

  status() {
    const assistant = this.assistant.status()
    this.assistant.lastPoll = Date.now()
    return {
      connection: this.connection,
      qrDataUrl: this.qrDataUrl,
      allowedNumber: this.inbox.number,
      selfContact: this.isOwner(this.inbox.number),
      messages: this.inbox.list(), assistant
    }
  }

  start(number) {
    if (!validNumber(number)) throw new Error('Masukkan 8–15 digit dengan kode negara.')
    if (this.isOwner(number)) throw new Error(selfError)
    const changed = number !== this.inbox.number
    if (changed) {
      this.drafts.clear()
      try {
        fs.writeFileSync(this.allowedFile + '.tmp', number, { mode: 0o600 })
        fs.renameSync(this.allowedFile + '.tmp', this.allowedFile)
      } catch {
        throw new Error('Nomor gagal disimpan. Periksa izin folder sesi.')
      }
      this.inbox.reset(number)
    }
    if (this.connection === 'loggedOut') {
      // Keep the revoked credentials separate from the next pairing.
      try {
        const dir = fs.mkdtempSync(path.join(this.authDir, 'session-'))
        fs.writeFileSync(this.sessionFile + '.tmp', path.basename(dir), { mode: 0o600 })
        fs.renameSync(this.sessionFile + '.tmp', this.sessionFile)
        this.sessionDir = dir
      } catch {
        throw new Error('Gagal menyiapkan sesi baru.')
      }
    }
    if (changed || this.connection === 'loggedOut') this.assistant.load()
    if (['idle', 'error', 'retry', 'loggedOut'].includes(this.connection)) {
      clearTimeout(this.timer)
      this.attempt = 0
      this.connect()
    }
    return this.status()
  }

  stop(state = 'idle') {
    this.assistant.cancel()
    ++this.generation
    clearTimeout(this.timer)
    this.inbox.reset(this.inbox.number)
    this.connection = state
    this.qrDataUrl = ''
    const socket = this.socket
    this.socket = null
    socket?.end()
  }

  retry() {
    this.stop('retry')
    const delay = Math.min(30000, 1500 * 2 ** this.attempt++)
    this.timer = setTimeout(() => this.connect(), delay)
  }

  async connect() {
    const generation = ++this.generation
    this.connection = 'connecting'
    try {
      await this.saving
      const { state, saveCreds } = await this.baileys.useMultiFileAuthState(this.sessionDir)
      if (generation !== this.generation) return
      const { version } = await this.baileys.fetchLatestBaileysVersion({ signal: AbortSignal.timeout(10000) })
      if (generation !== this.generation) return
      const socket = this.baileys.makeWASocket({ auth: state, version, printQRInTerminal: false })
      this.socket = socket
      let lastQr
      const persist = () => {
        if (generation !== this.generation) return
        this.saving = this.saving.then(saveCreds).catch(() => {
          if (generation === this.generation) this.stop('error')
        })
      }
      socket.ev.on('creds.update', persist)
      socket.ev.on('connection.update', async update => {
        if (generation !== this.generation) return
        if (update.connection === 'close') {
          const code = update.lastDisconnect?.error?.output?.statusCode
          const { loggedOut, connectionReplaced, badSession, forbidden, multideviceMismatch } = this.baileys.DisconnectReason
          if (code === loggedOut) {
            this.stop('loggedOut')
            try {
              fs.writeFileSync(path.join(this.sessionDir, 'logged-out'), '', { mode: 0o600 })
            } catch {
              this.assistant.notice = 'Status keluar gagal disimpan. Periksa izin folder sesi.'
            }
          } else if (code != null && [connectionReplaced, badSession, forbidden, multideviceMismatch].includes(code)) this.stop('error')
          else this.retry()
        } else if (update.connection === 'open') {
          persist()
          this.attempt = 0
          this.connection = 'open'
          this.qrDataUrl = ''
          lastQr = null
        } else if (update.qr) {
          lastQr = update.qr
          try {
            const data = await this.qr.toDataURL(update.qr)
            if (generation !== this.generation || lastQr !== update.qr) return
            this.connection = 'qr'
            this.qrDataUrl = data
          } catch {
            if (generation === this.generation && lastQr === update.qr) this.stop('error')
          }
        }
      })
      socket.ev.on('messages.upsert', event => {
        if (generation !== this.generation || this.connection !== 'open' || this.isOwner(this.inbox.number)) return
        try {
          this.drafts.clear()
          for (const item of event.messages) {
            if (item.key?.fromMe && (event.type === 'notify' ||
                (event.type === 'append' && this.assistant.armed && Number(item.messageTimestamp) * 1000 >= this.assistant.armedAt))) {
              this.assistant.owner(item)
            }
          }
          this.inbox.receive(event, item => this.assistant.receive(item))
        } catch {
          this.assistant.disarm()
          this.assistant.notice = 'Gagal mencatat pesan. Periksa penyimpanan lokal.'
        }
      })
    } catch {
      if (generation === this.generation) this.retry()
    }
  }

  handle(request) {
    switch (request.action) {
      case 'assistant': return this.assistant.handle(request)
      case 'status': return this.status()
      case 'start': return this.start(request.number)
      case 'stop':
        this.stop()
        return this.status()
      case 'source': {
        const item = this.inbox.source(request.id)
        return item.text
      }
      case 'input': {
        const item = this.inbox.source(request.id)
        return { text: item.text }
      }
      case 'prepare': {
        const item = this.inbox.source(request.id)
        if (typeof request.text !== 'string' || !/^\[Asisten AI\] \S/.test(request.text) ||
            request.text.length > 1600) {
          throw new Error('Draf tidak valid.')
        }
        for (const draft of this.drafts.values()) {
          if (draft.id === item.id) this.drafts.delete(draft.token)
        }
        const token = randomUUID()
        this.drafts.set(token, { id: item.id, number: item.key.remoteJid, text: request.text })
        return { token }
      }
      case 'send': {
        const draft = this.drafts.get(request.token)
        if (!draft) return Promise.reject(new Error('Draf tidak tersedia atau sudah dikirim.'))
        if (request.jid != null && request.jid !== draft.number) {
          return Promise.reject(new Error('Konfirmasi tidak cocok dengan draf.'))
        }
        if (request.text != null && request.text !== draft.text) {
          return Promise.reject(new Error('Konfirmasi tidak cocok dengan draf.'))
        }
        const item = this.inbox.source(draft.id)
        if (this.connection !== 'open' || !this.socket) throw new Error('WhatsApp belum terhubung.')
        this.drafts.delete(request.token)
        return this.inbox.send(item, draft.text, this.socket).then(() => {
          this.assistant.memory.add(this.assistant.contact, 'send:' + item.id, 'asisten', draft.text)
        })
      }
    }
    throw new Error('Perintah tidak dikenal.')

  }
}

async function main() {
  process.umask(0o077)
  // fd 0 is a private, full-duplex Unix socket inherited from Tauri.
  const channel = new Socket({ fd: 0, readable: true, writable: true })
  const app = new WhatsApp(process.env.MYTWIN_AUTH_DIR, require('lloyddevile-baileys'), require('qrcode'))
  app.restore()
  setInterval(() => app.assistant.memory.prune(), 3600000).unref()
  channel.on('close', async () => {
    app.stop()
    await app.saving
    process.exit(0)
  })
  const lines = createInterface({ input: channel, crlfDelay: Infinity })
  for await (const line of lines) {
    try {
      const result = await app.handle(JSON.parse(line))
      channel.write(JSON.stringify({ result }) + '\n')
    } catch (error) {
      channel.write(JSON.stringify({ error: error.message }) + '\n')
    }
  }
}

if (require.main === module) main().catch(() => process.exit(1))
module.exports = { WhatsApp }

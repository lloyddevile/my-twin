const fs = require('node:fs')
const path = require('node:path')
const { Socket } = require('node:net')
const { createInterface } = require('node:readline')
const { Assistant } = require('./assistant')
const { Inbox, validNumber, directNumber } = require('./inbox')

const selfError = 'Ini nomor akun yang login. Masukkan nomor orang yang mengirim pesan ke akun ini.'

class WhatsApp {
  constructor(authDir, baileys, qr) {
    this.authDir = authDir
    this.baileys = baileys
    this.qr = qr
    this.allowedFile = path.join(authDir, 'allowed-numbers.txt')
    this.legacyAllowedFile = path.join(authDir, 'allowed-number.txt')
    this.sessionFile = path.join(authDir, 'active-session.txt')
    this.sessionDir = authDir
    if (fs.existsSync(this.sessionFile)) {
      const name = fs.readFileSync(this.sessionFile, 'utf8').trim()
      if (!/^session-[a-zA-Z0-9]{6}$/.test(name)) throw new Error('Folder sesi tidak valid.')
      this.sessionDir = path.join(authDir, name)
    }
    const stored = fs.existsSync(this.allowedFile)
      ? fs.readFileSync(this.allowedFile, 'utf8').split(/\r?\n/)
      : fs.existsSync(this.legacyAllowedFile)
        ? [fs.readFileSync(this.legacyAllowedFile, 'utf8').trim()]
        : []
    this.inbox = new Inbox(stored)
    this.persistContacts()
    this.connection = 'idle'
    this.qrDataUrl = ''
    this.pairingCode = ''
    this.pairingNumber = ''
    this.pairingFile = path.join(authDir, 'pairing-pending')
    this.attempt = 0
    this.generation = 0
    this.saving = Promise.resolve()
    this.assistant = new Assistant(this)
  }

  restore() {
    if (this.connection !== 'idle') return
    if (fs.existsSync(path.join(this.sessionDir, 'logged-out'))) {
      this.connection = 'loggedOut'
      return
    }
    if (fs.existsSync(this.pairingFile)) return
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
    return {
      connection: this.connection,
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      allowedNumbers: this.inbox.numbers,
      allowedNumber: this.inbox.number,
      selfContact: this.inbox.numbers.some(number => this.isOwner(number)),
      messages: this.inbox.list(), assistant
    }
  }

  persistContacts() {
    try {
      fs.writeFileSync(this.allowedFile + '.tmp', this.inbox.numbers.join('\n') + (this.inbox.numbers.length ? '\n' : ''), { mode: 0o600 })
      fs.renameSync(this.allowedFile + '.tmp', this.allowedFile)
      fs.writeFileSync(this.legacyAllowedFile + '.tmp', this.inbox.number, { mode: 0o600 })
      fs.renameSync(this.legacyAllowedFile + '.tmp', this.legacyAllowedFile)
    } catch {
      throw new Error('Daftar kontak gagal disimpan. Periksa izin folder sesi.')
    }
  }

  addContact(number) {
    if (!validNumber(number)) throw new Error('Masukkan 8–15 digit dengan kode negara.')
    if (this.isOwner(number)) throw new Error(selfError)
    const first = this.inbox.numbers.length === 0
    this.inbox.addNumber(number)
    this.persistContacts()
    if (first) this.assistant.load()
    return this.status()
  }

  replaceContact(number) {
    if (!validNumber(number)) throw new Error('Masukkan 8–15 digit dengan kode negara.')
    if (this.isOwner(number)) throw new Error(selfError)
    this.inbox.setNumbers([number])
    this.persistContacts()
    this.assistant.load()
    return this.status()
  }

  removeContact(number) {
    if (!this.inbox.hasNumber(number)) throw new Error('Nomor tidak ada di daftar kontak AI.')
    this.inbox.removeNumber(number)
    this.persistContacts()
    this.assistant.removeContact(number)
    return this.status()
  }

  start(number) {
    if (number) this.replaceContact(number)
    if (this.connection === 'loggedOut') {
      const dir = fs.mkdtempSync(path.join(this.authDir, 'session-'))
      fs.writeFileSync(this.sessionFile + '.tmp', path.basename(dir), { mode: 0o600 })
      fs.renameSync(this.sessionFile + '.tmp', this.sessionFile)
      this.sessionDir = dir
      this.assistant.load()
    }
    if (['idle', 'error', 'retry', 'loggedOut'].includes(this.connection)) {
      clearTimeout(this.timer)
      this.attempt = 0
      this.connect()
    }
    return this.status()
  }

  legacyStart(number) {
    if (number) this.addContact(number)
    if (!validNumber(number)) throw new Error('Masukkan 8–15 digit dengan kode negara.')
    if (this.isOwner(number)) throw new Error(selfError)
    const changed = number !== this.inbox.number
    if (changed) {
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

  pair(number, accountNumber) {
    if (!validNumber(accountNumber)) throw new Error('Masukkan nomor akun WhatsApp 8–15 digit dengan kode negara.')
    this.pairingNumber = accountNumber
    this.pairingCode = ''
    const result = this.start(number)
    return result
  }

  stop(state = 'idle', preserveMode = false) {
    if (state !== 'retry' && !preserveMode) this.assistant.setMode('available')
    this.assistant.cancel()
    ++this.generation
    clearTimeout(this.timer)
    this.inbox.reset(this.inbox.numbers)
    this.connection = state
    this.qrDataUrl = ''
    this.pairingCode = ''
    if (state !== 'retry') {
      this.pairingNumber = ''
      try { fs.rmSync(this.pairingFile, { force: true }) } catch {}
    }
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
      // Use the protocol version shipped with this release, not a moving Web build.
      const logger = this.baileys.DEFAULT_CONNECTION_CONFIG?.logger.child({}, { level: 'silent' })
      const socket = this.baileys.makeWASocket({
        auth: state, logger, markOnlineOnConnect: false, emitOwnEvents: false,
        syncFullHistory: false
      })
      this.socket = socket
      let lastQr
      let pairingRequested = false
      const requestPairing = async () => {
        if (generation !== this.generation || pairingRequested || !this.pairingNumber ||
            state.creds?.registered || typeof socket.requestPairingCode !== 'function') return
        pairingRequested = true
        try {
          const code = await socket.requestPairingCode(this.pairingNumber)
          if (generation !== this.generation) return
          this.pairingCode = String(code || '').trim()
          this.connection = 'pairing'
          fs.writeFileSync(this.pairingFile, this.pairingNumber, { mode: 0o600 })
          persist()
        } catch {
          if (generation === this.generation) {
            pairingRequested = false
            this.pairingNumber = ''
            this.stop('error')
          }
        }
      }
      if (this.pairingNumber && !state.creds?.registered) {
        setTimeout(requestPairing, 1500).unref?.()
      }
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
          if (process.env.MYTWIN_DATA) {
            try {
              fs.writeFileSync(path.join(this.authDir, 'last-connected.txt'), new Date().toISOString(), { mode: 0o600 })
            } catch { /* Diagnostics must not interrupt session restoration. */ }
          }
          this.pairingCode = ''
          this.pairingNumber = ''
          try { fs.rmSync(this.pairingFile, { force: true }) } catch {}
          this.assistant.syncMode()
          this.qrDataUrl = ''
          lastQr = null
        } else if (update.qr) {
          if (this.pairingNumber) return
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
      socket.ev.on('messaging-history.set', ({ messages = [] }) => {
        if (generation !== this.generation || !this.inbox.numbers.length) return
        try {
          for (const message of messages) {
            const jid = message.key?.remoteJid
            const number = directNumber(message.key)
            if (this.inbox.hasNumber(number)) {
              this.assistant.memory.importMessages(this.assistant.contactFor(number), jid, [message])
            }
          }
        } catch {
          this.assistant.notice = 'Gagal menyimpan riwayat WhatsApp.'
        }
      })
      socket.ev.on('messages.upsert', async event => {
        if (generation !== this.generation || this.connection !== 'open') return
        try {
          for (const item of event.messages) {
            const key = item.key
            if (key?.remoteJid?.endsWith('@lid') && !directNumber(key)) {
              const mapping = socket.signalRepository?.lidMapping
              const pn = await mapping?.getPNForLID(key.remoteJid).catch(() => null)
              if (generation !== this.generation || this.connection !== 'open') return
              if (pn) item.key = { ...key, remoteJidAlt: pn }
            }
            if (item.key?.fromMe && (event.type === 'notify' ||
                (event.type === 'append' && this.assistant.armed && Number(item.messageTimestamp) * 1000 >= this.assistant.armedAt))) {
              const number = directNumber(item.key)
              this.assistant.owner({ ...item, number })
            }
          }
          this.inbox.receive(event, item => this.assistant.receive(item))
        } catch (error) {
          const code = typeof error?.code === 'string' ? error.code :
            typeof error?.name === 'string' ? error.name : 'WhatsApp'
          this.assistant.notice = 'Gagal mencatat pesan (' + code + '). Mode Sibuk tetap aktif.'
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
      case 'addContact': return this.addContact(request.number)
      case 'removeContact': return this.removeContact(request.number)
      case 'pair': return this.pair(request.number, request.account)
      case 'stop':
        this.stop()
        return this.status()
    }
    throw new Error('Perintah tidak dikenal.')

  }
}

async function main() {
  process.umask(0o077)
  // fd 0 is a private, full-duplex Unix socket inherited from Tauri.
  const channel = new Socket({ fd: 0, readable: true, writable: true })
  const app = new WhatsApp(process.env.MYTWIN_AUTH_DIR, require('@whiskeysockets/baileys'), require('qrcode'))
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

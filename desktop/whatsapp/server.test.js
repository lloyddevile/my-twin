const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setImmediate: tick } = require('node:timers/promises')
const { Inbox } = require('./inbox')
const { WhatsApp } = require('./server')

const number = '628000000000'
const other = '628000000001'
const jid = number + '@s.whatsapp.net'
const text = '[Asisten AI] Halo!'
function event(id = '1', remoteJid = jid) {
  return { type: 'notify', messages: [{ key: { id, remoteJid, fromMe: false }, messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: 'Hai' } }] }
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytwin-'))
  const sent = []
  const sockets = []
  const baileys = {
    DisconnectReason: { loggedOut: 401, connectionReplaced: 440, badSession: 500 },
    useMultiFileAuthState: async () => ({ state: {}, saveCreds: async () => {} }),
    generateMessageIDV2: () => require('node:crypto').randomUUID(),
    makeWASocket() {
      const socket = {
        ev: new EventEmitter(), end() {},
        async requestPairingCode() { return 'ABCD1234' },
        ws: new EventEmitter(),
        async sendMessage(...args) {
          sent.push(args)
          this.ws.emit('CB:ack,class:message', { attrs: { id: args[2].messageId } })
        }
      }
      sockets.push(socket)
      return socket
    }
  }
  const app = new WhatsApp(dir, baileys, require('qrcode'))
  app.assistant.alert = text => { app.assistant.notice = text }
  t.after(() => {
    app.stop()
    app.assistant.memory.db.close()
    fs.rmSync(dir, { recursive: true })
  })
  return { app, sockets, sent, dir }
}

async function connected(t) {
  const fixture = setup(t)
  fixture.app.start(number)
  await tick()
  const ev = fixture.sockets[0].ev
  ev.emit('connection.update', { connection: 'open' })
  ev.emit('messages.upsert', event())
  return { ...fixture, ev, id: fixture.app.status().messages[0].id }
}

test('empty contact, malformed number, groups, LID, self, other contacts and history are excluded', t => {
  const { app, sockets } = setup(t)
  app.inbox.receive(event())
  for (const value of ['', '1234', '0812345678', '+6281234567', '6281234567890123', '6281abcd']) {
    assert.throws(() => app.addContact(value))
  }
  assert.equal(sockets.length, 0)
  assert.deepEqual(app.status().messages, [])
  const inbox = new Inbox(number)
  for (const target of [other + '@s.whatsapp.net', number + '@lid', number + '@g.us', 'status@broadcast']) {
    inbox.receive(event('1', target))
  }
  const own = event()
  own.messages[0].key.fromMe = true
  inbox.receive(own)
  inbox.receive({ ...event(), type: 'append' })
  assert.deepEqual(inbox.list(), [])
})

test('deduplication, captions, bounded inbox and expired selections', () => {
  const inbox = new Inbox(number)
  const photo = event()
  photo.messages[0].message = { imageMessage: { caption: 'Pagi' } }
  inbox.receive(photo)
  inbox.receive(photo)
  assert.equal(inbox.list().length, 1)
  const [{ id, text }] = inbox.list()
  assert.equal(text, 'Pagi')
  for (let i = 2; i <= 51; i++) inbox.receive(event(String(i)))
  assert.equal(inbox.list().length, 50)
  assert.throws(() => inbox.source(id))
})

test('automatic replies require an armed session and a contact change revokes the queue', async t => {
  const { app, ev, sent, dir } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(app.assistant, 'generate', async input => ({ reply: text + ' ' + input.text }))
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('queued', 'Pesan yang menunggu'))
  assert.equal(app.assistant.queue.length, 1)
  app.start(other)
  t.mock.timers.tick(2000)
  await tick()
  assert.deepEqual(sent, [])
  assert.equal(app.assistant.queue.length, 0)
  assert.equal(app.assistant.armed, true)
  const restarted = new WhatsApp(dir)
  try { assert.equal(restarted.status().allowedNumber, other) }
  finally { restarted.assistant.memory.db.close() }
})

test('failed delivery is marked unknown and never retried automatically', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(app.assistant, 'generate', async () => ({ reply: text }))
  app.socket.sendMessage = async (...args) => { sent.push(args); throw new Error('timeout') }
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('fail', 'Hai'))
  t.mock.timers.tick(2000)
  await tick()
  await tick()
  assert.equal(app.status().messages[0].state, 'unknown')
  assert.equal(sent.length, 1)
  assert.equal(app.assistant.armed, true)
})

test('temporary disconnect clears selection, retry ignores old socket, logout stops reconnect', async t => {
  const { app, ev, sockets, id } = await connected(t)
  ev.emit('connection.update', { connection: 'close' })
  assert.equal(app.connection, 'retry')
  app.start(number)
  await tick()
  ev.emit('connection.update', { connection: 'open' })
  assert.equal(app.connection, 'connecting')
  const current = sockets[1].ev
  current.emit('connection.update', { connection: 'open' })
  ev.emit('messages.upsert', event())
  assert.deepEqual(app.status().messages, [])
  assert.throws(() => app.inbox.source(id))
  current.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } })
  assert.equal(app.connection, 'loggedOut')
  assert.equal(app.socket, null)
})

test('QR is generated as PNG and late QR completion cannot overwrite connected state', async t => {
  const { app, sockets } = setup(t)
  app.start(number)
  await tick()
  const [update] = sockets[0].ev.listeners('connection.update')
  await update({ qr: 'example' })
  assert.match(app.status().qrDataUrl, /^data:image\/png;base64,/)
  const pending = update({ qr: 'second' })
  await update({ connection: 'open' })
  await pending
  assert.equal(app.connection, 'open')
  assert.equal(app.status().qrDataUrl, '')
  app.stop()
  await update({ connection: 'close' })
  assert.equal(app.connection, 'idle')
})

test('pairing code links the account without replacing the allowed contact number', async t => {
  const { app } = setup(t)
  app.pair(number, other)
  await new Promise(resolve => setTimeout(resolve, 1600))
  assert.equal(app.connection, 'pairing')
  assert.equal(app.status().pairingCode, 'ABCD1234')
  assert.equal(app.status().allowedNumber, number)
  app.stop()
})

test('multiple contacts can be added and receive automatic replies', async t => {
  const { app, ev, sent } = await connected(t)
  app.addContact(other)
  assert.deepEqual(app.status().allowedNumbers, [number, other])
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(app.assistant, 'generate', async input => ({ reply: '[Asisten AI] ' + input.text }))
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('contact-a', 'Halo dari pertama'))
  const second = incoming('contact-b', 'Halo dari kedua')
  second.messages[0].key.remoteJid = other + '@s.whatsapp.net'
  ev.emit('messages.upsert', second)
  t.mock.timers.tick(2000)
  await tick()
  t.mock.timers.tick(2000)
  await tick()
  assert.equal(sent.length, 2)
  assert.deepEqual(sent.map(([target]) => target).sort(), [jid, other + '@s.whatsapp.net'].sort())
})

test('relink uses a fresh directory only after explicit start and preserves previous credentials', async t => {
  const { app, dir, sockets, ev } = await connected(t)
  fs.writeFileSync(path.join(dir, 'creds.json'), 'old')
  ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } })
  assert.equal(app.sessionDir, dir)
  assert.equal(app.start(number).connection, 'connecting')
  await tick()
  assert.notEqual(app.sessionDir, dir)
  const restarted = new WhatsApp(dir)
  try { assert.equal(restarted.sessionDir, app.sessionDir) }
  finally { restarted.assistant.memory.db.close() }
  assert.equal(fs.readFileSync(path.join(dir, 'creds.json'), 'utf8'), 'old')
  assert.equal(sockets.length, 2)
})

test('stop cancels a delayed connection and scheduled retries', async t => {
  const { app, sockets } = setup(t)
  let resume
  app.baileys.useMultiFileAuthState = () => new Promise(resolve => { resume = resolve })
  app.start(number)
  await tick()
  app.stop()
  resume({ state: {} })
  await tick()
  assert.equal(sockets.length, 0)
  app.baileys.useMultiFileAuthState = async () => { throw new Error('offline') }
  app.start(number)
  await tick()
  assert.equal(app.connection, 'retry')
  app.stop()
  await new Promise(resolve => setTimeout(resolve, 1600))
  assert.equal(app.connection, 'idle')
})

function option(app, op, data = {}) {
  return app.handle({ action: 'assistant', op, data: { version: app.assistant.version, number: app.inbox.number, ...data } })
}

test('profile validation, memory opt-out, retention, isolation and deletion', async t => {
  const { app, ev } = await connected(t)
  option(app, 'save', { config: { ...app.assistant.config, memory: false } })
  option(app, 'clear')
  ev.emit('messages.upsert', event('ignored'))
  assert.equal(option(app, 'history').rows.length, 0)
  const config = { ...option(app, 'profile').config, memory: true, days: 7, nickname: 'Kak' }
  assert.throws(() => option(app, 'save', { config: { ...config, model: 'model:cloud' } }))
  option(app, 'save', { config })
  ev.emit('messages.upsert', event('a'))
  ev.emit('messages.upsert', event('b'))
  const context = app.assistant.memory.context(app.assistant.contact, 'b')
  assert.equal(context, 'kontak: Hai')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(app.assistant, 'generate', async () => ({ reply: text }))
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('auto', 'Pesan setelah diaktifkan'))
  t.mock.timers.tick(2000)
  await tick()
  assert.deepEqual(option(app, 'history').rows.map(r => r.role), ['kontak', 'kontak', 'kontak', 'otomatis'])
  app.start(other)
  assert.equal(option(app, 'profile').config.memory, true)
  assert.equal(option(app, 'history').rows.length, 0)
  app.start(number)
  assert.equal(option(app, 'profile').config.nickname, 'Kak')
  const mem = app.assistant.memory
  mem.setSummary(app.assistant.contact, 'summary', 1)
  mem.db.exec("UPDATE history SET at=1 WHERE ref='a'")
  mem.prune()
  assert.equal(option(app, 'history').rows.length, 3)
  assert.equal(option(app, 'history').summary, '')
  option(app, 'save', { config: { ...config, memory: false } })
  assert.equal(mem.context(app.assistant.contact, 'b'), '')
  option(app, 'clear')
  assert.deepEqual(option(app, 'history').rows, [])
})

test('sleep schedule across midnight and during daytime', () => {
  const { sleepTime } = require('./assistant')
  const config = { schedule: true, start: '22:00', end: '06:00' }
  const at = hour => new Date(2026, 5, 1, hour, 0)
  assert.ok(sleepTime(config, at(23)))
  assert.ok(sleepTime(config, at(0)))
  assert.ok(!sleepTime(config, at(6)))
  assert.ok(sleepTime({ ...config, start: '11:00', end: '13:00' }, at(12)))
  assert.ok(!sleepTime({ ...config, schedule: false }, at(23)))
})

function incoming(id, body, own = false) {
  const message = event(id)
  message.messages[0].message.conversation = body
  message.messages[0].messageTimestamp = Math.floor(Date.now() / 1000)
  message.messages[0].key.fromMe = own
  return message
}

test('busy activates AI, skips media, takeover cancels pending reply', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.method(app.assistant, 'generate', async input => ({
    reply: '[Asisten AI] Qwen menjawab: ' + input.text
  }))
  option(app, 'save', { config: { ...app.assistant.config, notify: false } })
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('2', 'Apa kabar?'))
  assert.ok(app.assistant.timer)
  const audio = incoming('3', '')
  audio.messages[0].message = { audioMessage: { seconds: 10 } }
  ev.emit('messages.upsert', audio)
  assert.equal(app.status().messages[0].kind, 'audio')
  assert.equal(app.inbox.source(app.status().messages[0].id).kind, 'audio')
  ev.emit('messages.upsert', incoming('4', 'Hai!'))
  assert.ok(app.assistant.timer)
  ev.emit('messages.upsert', incoming('5', 'Aku sudah kembali', true))
  assert.equal(app.assistant.armed, false)
  assert.equal(app.assistant.timer, null)
  assert.equal(app.assistant.mode, 'available')
  option(app, 'mode', { mode: 'gaming' })
  ev.emit('messages.upsert', incoming('6', 'Ini darurat!'))
  assert.ok(app.assistant.armed)
  assert.match(app.assistant.notice, /penting/)
  assert.equal(sent.length, 0)
})

test('automatic AI reply is sent once after a short queue delay', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(app.assistant, 'generate', async input => ({
    reply: '[Asisten AI] Jawaban untuk ' + input.text
  }))
  option(app, 'mode', { mode: 'gaming' })
  ev.emit('messages.upsert', incoming('2', 'Lagi sibuk?'))
  t.mock.timers.tick(1999)
  assert.equal(sent.length, 0)
  t.mock.timers.tick(1)
  await tick()
  assert.equal(sent.length, 1)
  assert.equal(sent[0][0], jid)
  assert.equal(app.status().messages[0].reply, 'Jawaban untuk Lagi sibuk? ✦')
  assert.equal(app.status().messages[0].state, 'sent')
})

test('LID routing preserves the chat and only a matching server ACK completes delivery', async t => {
  const { app, ev } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  app.assistant.generate = async () => ({ reply: text })
  const lid = '123456789012345@lid'
  const socket = app.socket
  socket.signalRepository = { lidMapping: { getPNForLID: async () => jid } }
  let id
  socket.sendMessage = async (target, content, opts) => {
    assert.equal(target, lid)
    id = opts.messageId
  }
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', event('lid-in', lid))
  await tick()
  t.mock.timers.tick(2000)
  await tick()
  assert.ok(id)
  const ack = 'CB:ack,class:message'
  socket.ws.emit(ack, { attrs: { id: 'unrelated' } })
  await tick()
  assert.equal(app.status().messages[0].state, 'sending')
  socket.ws.emit(ack, { attrs: { id } })
  await tick()
  assert.equal(app.status().messages[0].state, 'sent')
  assert.equal(socket.ws.listenerCount(ack), 0)
  ev.emit('messages.upsert', incoming(id, 'normalized echo', true))
  const update = incoming('sync', '', true)
  update.messages[0].message = { protocolMessage: {} }
  ev.emit('messages.upsert', update)
  assert.equal(app.assistant.armed, true)
})

test('a negative ACK is never marked sent and never disables busy mode', async t => {
  const { app, ev } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  app.assistant.generate = async () => ({ reply: text })
  app.socket.sendMessage = async (_, __, { messageId }) => {
    app.socket.ws.emit('CB:ack,class:message', { attrs: { id: messageId, error: '400' } })
  }
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('reject', 'Halo'))
  t.mock.timers.tick(2000)
  await tick()
  assert.equal(app.status().messages[0].state, 'unknown')
  assert.match(app.status().messages[0].reason, /400/)
  assert.equal(app.assistant.armed, true)
})

test('summary requires explicit review, stale summaries cannot restore erased data', async t => {
  const { app, ev } = await connected(t)
  const media = require('./media')
  t.mock.method(media, 'summarize', async () => 'Unverified')
  option(app, 'save', { config: { ...app.assistant.config, memory: true } })
  ev.emit('messages.upsert', incoming('topic', 'Kapan makan?'))
  const job = option(app, 'summary')
  await tick()
  assert.equal(option(app, 'job', { job }).result, 'Unverified')
  assert.equal(option(app, 'history').summary, '')
  option(app, 'review', { job, text: 'Membahas makan siang.' })
  assert.equal(option(app, 'history').summary, 'Membahas makan siang.')
  option(app, 'clear', { all: true })
  assert.throws(() => option(app, 'review', { job, text: 'Old' }))
  assert.equal(option(app, 'history').summary, '')
})

test('media is opt-in, raw result is preserved and cannot cross contacts', async t => {
  const { app, ev } = await connected(t)
  const media = require('./media')
  const analyze = t.mock.method(media, 'analyze', async () => 'A house')
  t.mock.method(media, 'describe', async () => 'Rumah')
  const photo = event('photo')
  photo.messages[0].message = { imageMessage: { caption: 'Ini dia' } }
  ev.emit('messages.upsert', photo)
  option(app, 'mode', { mode: 'busy' })
  const id = app.status().messages[0].id
  assert.equal(analyze.mock.callCount(), 0)
  const job = option(app, 'analyze', { id })
  await tick()
  assert.equal(option(app, 'job', { job }).result, 'Ini dia\nRumah')
  assert.equal(option(app, 'raw', { id }), 'A house')
  assert.equal(app.inbox.source(id).text, 'Ini dia\nRumah')
  app.start(other)
  assert.throws(() => option(app, 'job', { job }))
  assert.throws(() => option(app, 'raw', { id }))
})

test('turning busy off cancels pending replies', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('fresh', 'Hai'))
  option(app, 'mode', { mode: 'available' })
  t.mock.timers.tick(9000)
  assert.equal(sent.length, 0)
  assert.equal(app.assistant.armed, false)
  option(app, 'mode', { mode: 'focus' })
})

test('startup waits for initial pairing and ignores an incomplete login', async t => {
  const { app, dir, sockets } = setup(t)
  app.restore()
  assert.equal(app.connection, 'idle')
  fs.writeFileSync(path.join(dir, 'allowed-number.txt'), number)
  fs.writeFileSync(path.join(dir, 'creds.json'), JSON.stringify({ registered: false }))
  const next = new WhatsApp(dir, app.baileys, app.qr)
  next.restore()
  await tick()
  assert.equal(next.connection, 'idle')
  assert.equal(sockets.length, 0)
  next.assistant.memory.db.close()
})

test('saved login reconnects on next launch, stops on logout and uses the new session after re-pairing', async t => {
  const { app, dir, sockets } = setup(t)
  const auth = require('@whiskeysockets/baileys').useMultiFileAuthState
  app.baileys.useMultiFileAuthState = auth
  const credentials = []
  const make = app.baileys.makeWASocket
  app.baileys.makeWASocket = options => {
    credentials.push(options.auth.creds)
    return make()
  }
  async function waitForSocket(count) {
    for (let i = 0; i < 200 && sockets.length < count; i++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(sockets.length, count)
    return sockets[count - 1].ev
  }
  function reopen() {
    const next = new WhatsApp(dir, app.baileys, app.qr)
    next.restore()
    return next
  }
  app.start(number)
  const first = await waitForSocket(1)
  credentials[0].me = { id: '628000000009:1@s.whatsapp.net' }
  first.emit('creds.update', {})
  first.emit('connection.update', { connection: 'open' })
  app.stop()
  await app.saving
  const next = reopen()
  next.restore()
  const second = await waitForSocket(2)
  assert.deepEqual(credentials[1].me, credentials[0].me)
  assert.equal(next.inbox.number, number)
  assert.equal(next.status().qrDataUrl, '')
  assert.equal(next.assistant.armed, false)
  second.emit('connection.update', { connection: 'open' })
  await next.saving
  assert.equal(next.connection, 'open')
  second.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } })
  const revoked = reopen()
  assert.equal(revoked.connection, 'loggedOut')
  assert.equal(sockets.length, 2)
  revoked.start(number)
  const third = await waitForSocket(3)
  assert.notEqual(revoked.sessionDir, dir)
  credentials[2].me = { id: '628000000009:2@s.whatsapp.net' }
  third.emit('connection.update', { connection: 'open' })
  await revoked.saving
  revoked.stop()
  const restored = reopen()
  await waitForSocket(4)
  assert.equal(restored.sessionDir, revoked.sessionDir)
  assert.deepEqual(credentials[3].me, credentials[2].me)
  for (const instance of [next, revoked, restored]) {
    instance.stop()
    instance.assistant.memory.db.close()
  }
})

test('own login number is flagged after pairing and corrected without reconnecting', async t => {
  const { app, sockets, sent, dir } = setup(t)
  app.start(number)
  await tick()
  const socket = sockets[0]
  socket.user = { id: number + ':7@s.whatsapp.net' }
  socket.ev.emit('connection.update', { connection: 'open' })
  assert.equal(app.status().selfContact, true)
  assert.throws(() => option(app, 'mode', { mode: 'busy' }), /kontak lain/)
  socket.ev.emit('messages.upsert', event('ignored', other + '@s.whatsapp.net'))
  assert.equal(app.status().messages.length, 0)
  assert.equal(app.start(other).selfContact, false)
  assert.equal(app.connection, 'open')
  assert.equal(app.socket, socket)
  assert.equal(app.assistant.armed, false)
  socket.user.id = jid
  assert.throws(() => app.start(number), /akun yang login/)
  assert.equal(fs.readFileSync(path.join(dir, 'allowed-number.txt'), 'utf8'), other)
  socket.ev.emit('messages.upsert', event('accepted', other + '@s.whatsapp.net'))
  assert.equal(app.status().messages.length, 1)
  assert.deepEqual(sent, [])
})

test('busy alone answers consecutive questions without UI polling', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  app.assistant.generate = async input => ({ reply: '[Asisten AI] ' + input.text })
  assert.ok(option(app, 'mode', { mode: 'busy' }).armed)
  for (const body of ['Apa kabar?', 'Lagi apa?', 'Lagi apa?']) {
    ev.emit('messages.upsert', incoming(body, body))
  }
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(2000)
    await tick()
  }
  assert.deepEqual(sent.map(call => call[1].text), ['Apa kabar? ✦', 'Lagi apa? ✦'])
})

test('history is context only, ordered by message time and isolated by number', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fetch = app.socket.fetchMessageHistory = t.mock.fn(async () => {})
  let context
  app.assistant.generate = async input => { context = input.context; return { reply: text } }
  option(app, 'mode', { mode: 'busy' })
  ev.emit('messages.upsert', incoming('live', 'Bagaimana?'))
  await tick()
  assert.equal(fetch.mock.callCount(), 1)
  const old = incoming('old', 'Biasanya pakai sapaan bro', true).messages[0]
  old.messageTimestamp -= 86400
  const foreign = event('foreign', other + '@s.whatsapp.net').messages[0]
  foreign.messageTimestamp -= 3600
  ev.emit('messaging-history.set', { messages: [foreign, old, old] })
  t.mock.timers.tick(2000)
  await tick()
  assert.match(context, /pemilik: Biasanya pakai sapaan bro/)
  assert.deepEqual(option(app, 'history').rows.map(r => r.ref), ['old', '1', 'live', 'out:live'])
  assert.equal(sent.length, 1)
  option(app, 'clear')
  ev.emit('messaging-history.set', { messages: [old] })
  assert.equal(option(app, 'history').rows.length, 0)
})

test('weekly activity follows the starting day across midnight', () => {
  const { activity } = require('./personality')
  const config = { from: '22:00', until: '02:00', period: 'hari kerja', activity: 'busy' }
  const at = (day, hour) => new Date(2027, 0, day, hour)
  assert.equal(activity(config, at(1, 22)), 'busy')
  assert.equal(activity(config, at(2, 1)), 'busy')
  assert.equal(activity(config, at(2, 2)), 'available')
  assert.equal(activity(config, at(2, 23)), 'available')
  assert.equal(activity({ ...config, period: 'akhir pekan' }, at(2, 23)), 'busy')
})

test('smart schedule respects sleep, queues only in window and takeover stays manual', async t => {
  const { app, ev } = await connected(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2027, 0, 4, 13, 59).getTime() })
  option(app, 'save', {config: {...app.assistant.config, activity:'busy', schedule:true, start:'15:00', end:'15:30'}})
  assert.equal(option(app, 'mode', {mode:'smart'}).armed, false)
  t.mock.timers.tick(60000)
  assert.equal(app.status().assistant.armed, true)
  ev.emit('messages.upsert', incoming('window', 'Halo'))
  assert.equal(app.status().assistant.queued, 1)
  t.mock.timers.setTime(new Date(2027, 0, 4, 15, 0).getTime())
  assert.equal(app.status().assistant.mode, 'sleep')
  assert.equal(app.status().assistant.queued, 0)
  option(app, 'takeover')
  t.mock.timers.setTime(new Date(2027, 0, 4, 15, 31).getTime())
  assert.equal(app.status().assistant.mode, 'available')
})

test('important messages notify without blocking automatic replies', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let finish
  t.mock.method(app.assistant, 'generate', () => new Promise(resolve => { finish = resolve }))
  option(app, 'save', { config: {...app.assistant.config, keywords:'telepon balik, hubungi ibu'} })
  option(app, 'mode', {mode:'busy'})
  ev.emit('messages.upsert', incoming('before','Halo'))
  t.mock.timers.tick(2000)
  assert.equal(app.status().assistant.processing, true)
  ev.emit('messages.upsert', incoming('urgent1','TELEPON BALIK ya'))
  assert.equal(app.status().messages[0].important, true)
  ev.emit('messages.upsert', incoming('urgent2','darurat'))
  assert.equal(app.status().messages[0].important, true)
  assert.equal(app.status().assistant.queued, 2)
  finish({reply:text})
  await tick()
  assert.equal(sent.length, 1)
  assert.equal(app.status().assistant.armed, true)
})

test('training examples and relationship are contact scoped and simulation excludes private profile', async t => {
  const { app } = await connected(t)
  const corrections = [{prompt:'Halo', answer:'Selamat pagi, Pak.'}]
  const config = {...app.assistant.config, corrections, relationship:'dosen'}
  option(app, 'save', {config})
  assert.throws(() => option(app, 'save', {config:{...config, corrections:Array(13).fill(corrections[0])}}))
  let received
  t.mock.method(app.assistant, 'generate', async input => { received = input; return {reply:text} })
  option(app, 'simulate', {text:'Halo', asContact:true})
  await tick()
  assert.equal(received.preview, false)
  assert.equal(received.config.relationship, 'dosen')
  app.start(other)
  assert.deepEqual(app.assistant.config.corrections, [])
  assert.equal(app.assistant.config.relationship, 'umum')
  app.start(number)
  assert.deepEqual(app.assistant.config.corrections, corrections)
})

test('owner editor preserves extra keys and rejects stale or invalid updates', t => {
  const {readOwner, saveOwner} = require('./personality')
  const {dir} = setup(t)
  const file = path.join(dir, 'test-owner.json')
  fs.writeFileSync(file, JSON.stringify({extra:'keep'}))
  const {revision} = readOwner(file)
  const owner = { identity:'Test', study:'', roles:'', classes:'', evening:'', private:{ birth:'', partner:'', sleep:'' } }
  saveOwner({owner,revision},file)
  assert.equal(readOwner(file).owner.extra,'keep')
  assert.throws(() => saveOwner({owner,revision},file))
  assert.throws(() => saveOwner({owner:{...owner, identity:1},revision:readOwner(file).revision},file))
  assert.equal(readOwner(file).owner.identity,'Test')
})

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
  return { type: 'notify', messages: [{ key: { id, remoteJid, fromMe: false }, message: { conversation: 'Hai' } }] }
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytwin-'))
  const sent = []
  const sockets = []
  const baileys = {
    DisconnectReason: { loggedOut: 401, connectionReplaced: 440, badSession: 500 },
    useMultiFileAuthState: async () => ({ state: {}, saveCreds: async () => {} }),
    fetchLatestBaileysVersion: async () => ({ version: [] }),
    makeWASocket() {
      const socket = { ev: new EventEmitter(), end() {}, async sendMessage(...args) { sent.push(args) } }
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
    assert.throws(() => app.start(value))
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

test('a new message cannot redirect a prepared draft, and send is single-use', async t => {
  const { app, ev, sent, id } = await connected(t)
  assert.equal(app.handle({ action: 'source', id }), 'Hai')
  assert.throws(() => app.handle({ action: 'prepare', id, text: 'Halo!' }))
  const draft = app.handle({ action: 'prepare', id, text })
  ev.emit('messages.upsert', event('2'))
  await assert.rejects(app.handle({ action: 'send', token: 'wrong' }))
  await assert.rejects(app.handle({ action: 'send', token: draft.token }))
  assert.deepEqual(sent, [])
  assert.deepEqual(app.status().messages.map(m => m.state), ['ready', 'ready'])
})

test('a contact change revokes both pending and in-progress drafts', async t => {
  const { app, ev, sent, id, dir } = await connected(t)
  const { token } = app.handle({ action: 'prepare', id, text })
  app.start(other)
  ev.emit('messages.upsert', event())
  assert.deepEqual(app.status().messages, [])
  assert.equal(new WhatsApp(dir).status().allowedNumber, other)
  app.start(number)
  ev.emit('messages.upsert', event())
  assert.throws(() => app.handle({ action: 'prepare', id, text }))
  await assert.rejects(app.handle({ action: 'send', token }))
  assert.deepEqual(sent, [])
})

test('failed delivery is never retried automatically', async t => {
  const { app, id } = await connected(t)
  app.socket.sendMessage = async () => { throw new Error('timeout') }
  const { token } = app.handle({ action: 'prepare', id, text })
  await assert.rejects(app.handle({ action: 'send', token }), /Periksa WhatsApp/)
  assert.equal(app.status().messages[0].state, 'unknown')
  assert.throws(() => app.handle({ action: 'prepare', id, text }))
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
  assert.throws(() => app.handle({ action: 'source', id }))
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

test('relink uses a fresh directory only after explicit start and preserves previous credentials', async t => {
  const { app, dir, sockets, ev } = await connected(t)
  fs.writeFileSync(path.join(dir, 'creds.json'), 'old')
  ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } })
  assert.equal(app.sessionDir, dir)
  assert.equal(app.start(number).connection, 'connecting')
  await tick()
  assert.notEqual(app.sessionDir, dir)
  assert.equal(new WhatsApp(dir).sessionDir, app.sessionDir)
  assert.equal(fs.readFileSync(path.join(dir, 'creds.json'), 'utf8'), 'old')
  assert.equal(sockets.length, 2)
})

test('stop cancels a delayed connection and scheduled retries', async t => {
  const { app, sockets } = setup(t)
  let resume
  app.baileys.fetchLatestBaileysVersion = () => new Promise(resolve => { resume = resolve })
  app.start(number)
  await tick()
  app.stop()
  resume({ version: [] })
  await tick()
  assert.equal(sockets.length, 0)
  app.baileys.fetchLatestBaileysVersion = async () => { throw new Error('offline') }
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

test('profile validation, no storage before consent, retention, isolation and deletion', async t => {
  const { app, ev } = await connected(t)
  assert.equal(option(app, 'history').rows.length, 0)
  const config = { ...option(app, 'profile').config, memory: true, days: 7, nickname: 'Kak' }
  assert.throws(() => option(app, 'save', { config: { ...config, model: 'model:cloud' } }))
  option(app, 'save', { config })
  ev.emit('messages.upsert', event('a'))
  ev.emit('messages.upsert', event('b'))
  const [message] = app.status().messages
  const context = app.assistant.memory.context(app.assistant.contact, 'b')
  assert.equal(context, 'kontak: Hai')
  const { token } = app.handle({ action: 'prepare', id: message.id, text })
  await app.handle({ action: 'send', token })
  assert.deepEqual(option(app, 'history').rows.map(r => r.role), ['kontak', 'kontak', 'asisten'])
  app.start(other)
  assert.equal(option(app, 'profile').config.memory, false)
  assert.equal(option(app, 'history').rows.length, 0)
  app.start(number)
  assert.equal(option(app, 'profile').config.nickname, 'Kak')
  const mem = app.assistant.memory
  mem.setSummary(app.assistant.contact, 'summary', 1)
  mem.db.exec("UPDATE history SET at=1 WHERE ref='a'")
  mem.prune()
  assert.equal(option(app, 'history').rows.length, 2)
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

test('only explicit consent can arm, no auto for media or complex requests, takeover cancels pending reply', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.method(app.assistant, 'generate', async input => ({
    reply: '[Asisten AI] Qwen menjawab: ' + input.text
  }))
  option(app, 'save', { config: { ...app.assistant.config, notify: false } })
  assert.throws(() => option(app, 'arm', { consent: true }))
  option(app, 'mode', { mode: 'busy' })
  assert.throws(() => option(app, 'arm', { consent: false }))
  assert.throws(() => option(app, 'arm', { number: other, consent: true }))
  option(app, 'arm', { consent: true })
  ev.emit('messages.upsert', incoming('2', 'Apa kabar?'))
  assert.ok(app.assistant.timer)
  const audio = incoming('3', '')
  audio.messages[0].message = { audioMessage: { seconds: 10 } }
  ev.emit('messages.upsert', audio)
  assert.equal(app.status().messages[0].kind, 'audio')
  assert.throws(() => app.assistant.input(app.status().messages[0].id))
  option(app, 'arm', { consent: true })
  ev.emit('messages.upsert', incoming('4', 'Hai!'))
  assert.ok(app.assistant.timer)
  ev.emit('messages.upsert', incoming('5', 'Aku sudah kembali', true))
  assert.equal(app.assistant.armed, false)
  assert.equal(app.assistant.timer, null)
  assert.equal(app.assistant.mode, 'available')
  option(app, 'mode', { mode: 'gaming' })
  option(app, 'arm', { consent: true })
  ev.emit('messages.upsert', incoming('6', 'Ini darurat!'))
  assert.ok(!app.assistant.armed)
  assert.match(app.assistant.notice, /penting/)
  assert.equal(sent.length, 0)
})

test('single labeled auto response, throttle and duplicate protection', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(app.assistant, 'generate', async input => ({
    reply: '[Asisten AI] Jawaban untuk ' + input.text
  }))
  option(app, 'mode', { mode: 'gaming' })
  option(app, 'arm', { consent: true, simulation: true })
  ev.emit('messages.upsert', incoming('2', 'Lagi sibuk?'))
  t.mock.timers.tick(7999)
  assert.equal(sent.length, 0)
  t.mock.timers.tick(1)
  await tick()
  assert.equal(sent.length, 0)
  assert.equal(app.status().messages[0].reason, 'Simulasi: balasan tidak dikirim ke WhatsApp.')
  assert.match(app.status().messages[0].reply, /^\[Asisten AI\]/)
  ev.emit('messages.upsert', incoming('2', 'Lagi sibuk?'))
  ev.emit('messages.upsert', incoming('3', 'Halo'))
  t.mock.timers.tick(9000)
  assert.equal(sent.length, 0)
  app.start(other)
  assert.equal(app.assistant.armed, false)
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
  assert.equal(app.handle({ action: 'input', id }).text, 'Ini dia\nRumah')
  app.start(other)
  assert.throws(() => option(app, 'job', { job }))
  assert.throws(() => option(app, 'raw', { id }))
})

test('unresponsive UI or new settings revoke automatic sends', async t => {
  const { app, ev, sent } = await connected(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  option(app, 'mode', { mode: 'busy' })
  option(app, 'arm', { consent: true })
  ev.emit('messages.upsert', incoming('fresh', 'Hai'))
  app.assistant.lastPoll = Date.now() - 20000
  t.mock.timers.tick(9000)
  assert.equal(sent.length, 0)
  assert.equal(app.assistant.armed, false)
  const old = app.assistant.version
  option(app, 'mode', { mode: 'focus' })
  assert.throws(() => option(app, 'arm', { version: old, consent: true }))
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
  const auth = require('lloyddevile-baileys/lib/Utils/use-multi-file-auth-state').useMultiFileAuthState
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
    t.after(() => { next.stop(); next.assistant.memory.db.close() })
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
})

test('own login number is flagged after pairing and corrected without reconnecting', async t => {
  const { app, sockets, sent, dir } = setup(t)
  app.start(number)
  await tick()
  const socket = sockets[0]
  socket.user = { id: number + ':7@s.whatsapp.net' }
  socket.ev.emit('connection.update', { connection: 'open' })
  assert.equal(app.status().selfContact, true)
  option(app, 'mode', { mode: 'busy' })
  assert.throws(() => option(app, 'arm', { consent: true }), /pengirim/)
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

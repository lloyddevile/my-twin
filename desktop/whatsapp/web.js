const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { passwordStore } = require('./password')
const { WhatsApp } = require('./server')

const ui = path.resolve(__dirname, '../ui')
const types = { js:'text/javascript', svg:'image/svg+xml', css:'text/css', png:'image/png',
  webmanifest:'application/manifest+json', html:'text/html' }
const files = new Set(['app.js', 'workspace.js', 'dashboard.js', 'practice.js', 'web.js',
  'hub.js', 'hub.css', 'glass.css', 'style.css', 'web.css', 'grain.svg', 'phone.svg', 'cat.svg', 'icon-192.png', 'icon-512.png',
  'manifest.webmanifest', 'sw.js'])
const commands = new Map([['whatsapp_status','status'], ['whatsapp_start','start'], ['whatsapp_add_contact','addContact'], ['whatsapp_remove_contact','removeContact'], ['whatsapp_pair','pair'], ['whatsapp_stop','stop']])
const operations = new Set(['raw','monitor','profile','history','mode','takeover','job','saveOwner',
  'brain','photo','providers','fact','deleteFact','events','event','deleteEvent','daily','source','pause','dismiss','settings','push','key',
  'owner','review','save','clear','simulate','analyze','summary'])
const token = () => randomBytes(32).toString('base64url')

function createWeb(app, origin, passwords, setupUser) {
  const url = new URL(origin)
  const secure = url.protocol === 'https:'
  if (url.origin !== origin || (!secure && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))) {
    throw Error('Gunakan origin HTTPS tanpa garis miring akhir atau HTTP 127.0.0.1.')
  }
  if (typeof passwords?.authenticate !== 'function') throw Error('Penyimpanan password tidak valid.')
  const cookie = secure ? '__Host-mytwin' : 'mytwin'
  const sessions = new Map()
  const streams = new Map()
  app.notifyAndroid = (tag, kind) => {
    for (const [sid, response] of streams) {
      if (!(sessions.get(sid) > Date.now())) response.end()
      else response.write('data: ' + JSON.stringify({ tag, kind }) + '\n\n')
    }
  }
  const lifetime = 12 * 3600
  const failures = []
  const pages = {
    login: fs.readFileSync(path.join(ui,'login.html'),'utf8'),
    app: fs.readFileSync(path.join(ui,'index.html'),'utf8')
      .replace('</head>', '<link rel="manifest" href="/manifest.webmanifest"><link rel="stylesheet" href="/web.css"><meta name="theme-color" content="#19181b"></head>')
      .replace('<script src="app.js">', '<script src="/web.js"></script><script src="app.js">')
  }
  return http.createServer({ requestTimeout:15000, headersTimeout:10000 }, async (req, res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, {'Content-Type': type + (type.startsWith('text/') ? '; charset=utf-8' : '')})
      res.end(type === 'application/json' ? JSON.stringify(data) : data)
    }
    const fail = (code, error) => send(code, {error})
    const setCookie = (value, age) => res.setHeader('Set-Cookie',
      cookie + '=' + value + '; HttpOnly; Path=/; SameSite=Strict; Max-Age=' + age + (secure ? '; Secure' : ''))
    if (req.headers.host !== url.host) return fail(403,'Host tidak sesuai.')
    const id = req.headers.cookie?.split(/;\s*/).find(s => s.startsWith(cookie + '='))?.slice(cookie.length + 1)
    const authenticated = () => sessions.get(id) > Date.now()
    // Only opt in behind Tailscale Serve, which replaces incoming identity headers.
    const canSetup = !passwords.configured() && (secure
      ? !!setupUser && req.headers['tailscale-user-login'] === setupUser
      : !req.headers['x-forwarded-for'])
    try {
      if (req.method === 'GET') {
        if (req.url === '/api/android/events') {
          if (!authenticated()) return fail(401, 'Sesi berakhir.')
          streams.get(id)?.end()
          streams.set(id, res)
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
          res.write(': connected\n\n')
          const timer = setInterval(() => {
            if (!authenticated() || res.writableNeedDrain) res.end()
            else res.write(': keepalive\n\n')
          }, 25000)
          res.on('close', () => {
            clearInterval(timer)
            if (streams.get(id) === res) streams.delete(id)
          })
          return
        }
        if (req.url === '/') {
          if (!passwords.configured() && !canSetup) return fail(403,'Buka lewat akun Tailscale pemilik untuk membuat password.')
          return send(200, authenticated() ? pages.app : canSetup ?
            pages.login.replace('id="login"', 'id="login" data-setup="true"') : pages.login, 'text/html')
        }
        const file = req.url.slice(1)
        if (!files.has(file)) return fail(404,'Tidak ditemukan.')
        return send(200, await fs.promises.readFile(path.join(ui,file)), types[file.split('.').pop()])
      }
      if (req.method !== 'POST' || req.headers.origin !== origin ||
          req.headers['content-type']?.split(';')[0] !== 'application/json') return fail(403,'Permintaan ditolak.')
      const setup = req.url === '/api/setup'
      if (setup && !canSetup) return fail(403,'Pembuatan password tidak tersedia.')
      if (!setup && req.url !== '/api/login' && !authenticated()) return fail(401,'Silakan masuk kembali.')
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 65536) return fail(413,'Data terlalu besar.')
        chunks.push(chunk)
      }
      const body = JSON.parse(Buffer.concat(chunks).toString())
      const change = req.url === '/api/password'
      if (req.url === '/api/login' || setup || change) {
        const now = Date.now()
        while (failures.length && failures[0] < now - 60000) failures.shift()
        if (failures.length >= 10) return fail(429,'Tunggu satu menit sebelum mencoba lagi.')
        if (change && (!authenticated() || typeof body?.next !== 'string')) return fail(400,'Periksa password baru.')
        if (!await passwords.authenticate(body?.password, change ? body.next : undefined, setup)) {
          failures.push(now)
          return fail(change ? 400 : 401,'Password salah.')
        }
        if (change) sessions.clear()
        sessions.delete(id)
        for (const [sid, expires] of sessions) if (expires <= now) sessions.delete(sid)
        if (sessions.size >= 8) sessions.delete(sessions.keys().next().value)
        const sid = token()
        sessions.set(sid, now + lifetime * 1000)
        setCookie(sid, lifetime)
        return send(200,{ok:true})
      }
      if (!authenticated()) return fail(401,'Sesi berakhir.')
      if (req.url === '/api/logout') {
        sessions.delete(id)
        setCookie('',0)
        return send(200,{ok:true})
      }
      if (req.url !== '/api/command') return fail(404,'Tidak ditemukan.')
      const { command, args = {} } = body
      let request
      if (commands.has(command)) request = {action:commands.get(command), number:args.number, account:args.account}
      else if (command === 'assistant' && operations.has(args.op)) {
        request = {action:'assistant', op:args.op, data:args.data || {}}
      } else return fail(400,'Perintah tidak tersedia.')
      const result = await app.handle(request)
      return send(200,{result})
    } catch (error) {
      const internal = error.code || error instanceof SyntaxError || error instanceof TypeError
      return fail(400, internal ? 'Permintaan gagal. Periksa data atau layanan server.' : error.message)
    }
  })
}

function start() {
  process.umask(0o077)
  const root = path.resolve(__dirname, '../..')
  const dir = path.resolve(process.env.MYTWIN_DATA || path.join(os.homedir(), '.mytwin-server'))
  const port = Number(process.env.PORT || 8787)
  const origin = process.env.MYTWIN_ORIGIN || 'http://127.0.0.1:' + port
  const auth = path.join(dir,'whatsapp-auth')
  fs.mkdirSync(auth,{recursive:true, mode:0o700})
  const passwords = passwordStore(dir)
  process.env.MYTWIN_WORKER ||= path.join(root,'target/release',process.platform === 'win32' ? 'mytwin.exe' : 'mytwin')
  fs.accessSync(process.env.MYTWIN_WORKER, fs.constants.X_OK)
  process.env.MYTWIN_OWNER_FILE ||= process.env.MYTWIN_DATA ? path.join(dir,'owner.local.json') : path.join(root,'owner.local.json')
  process.env.MYTWIN_DATA ||= dir
  const app = new WhatsApp(auth,require('@whiskeysockets/baileys'),require('qrcode'))
  app.push = require('./push').createPush(app.assistant.memory.db,dir)
  setInterval(()=>app.assistant.reminders(),15000).unref()
  const server = createWeb(app,origin,passwords,process.env.MYTWIN_SETUP_TAILSCALE_USER)
  const bind = process.env.MYTWIN_BIND || '127.0.0.1'
  if(bind!=='127.0.0.1' && (!origin.startsWith('https://') || !passwords.configured())) {
    throw Error('Untuk jaringan privat, atur origin HTTPS dan buat password melalui loopback terlebih dahulu.')
  }
  server.listen(port,bind, () => {
    console.log('MyTwin: ' + origin)
    app.restore()
  })
  setInterval(() => { app.assistant.memory.prune(); app.assistant.journal.prune() },3600000).unref()
  let stopping = false
  async function stop() {
    if (stopping) return
    stopping = true
    server.close()
    server.closeAllConnections()
    app.stop('idle', true)
    await app.saving
    app.assistant.memory.db.close()
    process.exit(0)
  }
  process.once('SIGTERM',stop)
  process.once('SIGINT',stop)
}
if (require.main === module) start()
module.exports = {createWeb,start}

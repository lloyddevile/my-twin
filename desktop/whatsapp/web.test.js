const {test} = require('node:test')
const assert = require('node:assert/strict')
const {randomBytes} = require('node:crypto')
const {createWeb} = require('./web')

test('profile editor uses the worker path set after module initialization', t => {
  const fs = require('node:fs')
  const path = require('node:path')
  const {readOwner} = require('./personality')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mytwin-profile-'))
  const old = process.env.MYTWIN_OWNER_FILE
  t.after(() => {
    if (old === undefined) delete process.env.MYTWIN_OWNER_FILE
    else process.env.MYTWIN_OWNER_FILE = old
    fs.rmSync(dir, {recursive:true})
  })
  process.env.MYTWIN_OWNER_FILE = path.join(dir, 'owner.local.json')
  fs.writeFileSync(process.env.MYTWIN_OWNER_FILE, JSON.stringify({identity:'Test owner'}))
  assert.equal(readOwner().owner.identity, 'Test owner')
})

async function fixture(t, setup = false) {
  const secret = randomBytes(32).toString('base64url')
  const origin = 'https://mytwin.example'
  const seen = []
  const app = {handle(request) { seen.push(request); return {ok:true} }}
  const fs = require('node:fs')
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'mytwin-login-'))
  t.after(() => fs.rmSync(dir,{recursive:true}))
  const passwords = require('./password').passwordStore(dir)
  if (!setup) await passwords.authenticate(secret,undefined,true)
  const server = createWeb(app, origin, passwords, 'owner@example.com')
  await new Promise(resolve => server.listen(0,'127.0.0.1', resolve))
  t.after(() => server.close())
  const request = (route, body, headers = {}) => new Promise((resolve,reject) => {
    const req = require('node:http').request({
      host:'127.0.0.1', port:server.address().port, path:route,
      method:body === undefined ? 'GET' : 'POST',
      headers:{host:'mytwin.example',origin,'content-type':'application/json',...headers}
    }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve({status:res.statusCode,headers:res.headers,text}))
    })
    req.on('error',reject)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
  return {secret, request, seen, server, app}
}

test('Android alert stream requires login and stops sending after logout', {timeout:15000}, async t => {
  const {secret, request, server, app} = await fixture(t)
  const route = '/api/android/events'
  assert.equal((await request(route)).status,401)
  const login = await request('/api/login',{password:secret})
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  const stream = await new Promise((resolve,reject) => {
    require('node:http').get({host:'127.0.0.1',port:server.address().port,path:route,
      headers:{host:'mytwin.example',cookie}},resolve).on('error',reject)
  })
  t.after(() => stream.destroy())
  assert.equal(stream.headers['content-type'],'text/event-stream')
  app.notifyAndroid('abc','important')
  await request('/api/logout',{}, {cookie})
  app.notifyAndroid('revoked','important')
  let text = ''
  for await (const chunk of stream) text += chunk
  assert.match(text, /"tag":"abc"/)
  assert.doesNotMatch(text, /revoked/)
})

test('web login, authenticated command, logout and revoked session', async t => {
  const {secret,request,seen} = await fixture(t)
  const body = {command:'assistant',args:{op:'owner'}}
  assert.match((await request('/')).text,/id="login"/)
  assert.equal((await request('/api/command',body)).status,401)
  assert.equal((await request('/api/login',{password:'bad'})).status,401)
  const login = await request('/api/login',{password:secret})
  const set = login.headers['set-cookie'][0]
  for (const flag of ['HttpOnly','SameSite=Strict','Secure','__Host-mytwin=']) assert.ok(set.includes(flag))
  const headers = {cookie:set.split(';')[0]}
  assert.match((await request('/',undefined,headers)).text,/id="home"/)
  assert.equal((await request('/api/command',body,headers)).status,200)
  assert.deepEqual(seen,[{action:'assistant',op:'owner',data:{}}])
  assert.equal((await request('/api/logout',{},headers)).status,200)
  assert.equal((await request('/api/command',body,headers)).status,401)
})

test('static allowlist, origin, input size, command restrictions and login limits', async t => {
  const {secret,request,seen} = await fixture(t)
  for (const file of ['/owner.local.json','/../owner.local.json','/access.key','/server.js','/whatsapp-auth/creds.json','/mytwin.sqlite']) {
    assert.equal((await request(file)).status,404)
  }
  assert.equal((await request('/manifest.webmanifest')).status,200)
  assert.equal((await request('/api/login',{password:secret},{origin:'https://other.example'})).status,403)
  assert.equal((await request('/api/login',{password:secret},{host:'other.example'})).status,403)
  assert.equal((await request('/api/login',{password:'a'.repeat(66000)})).status,413)
  const login = await request('/api/login',{password:secret})
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  const command = {command:'whatsapp_start',args:{number:'6280000000'}}
  assert.equal((await request('/api/command',command,{cookie,origin:'null'})).status,403)
  assert.equal((await request('/api/command',{command:'assistant',args:{op:'unknown'}},{cookie})).status,400)
  assert.deepEqual(seen,[])
  for(let i=0;i<10;i++) await request('/api/login',{password:'wrong'})
  assert.equal((await request('/api/login',{password:'wrong'})).status,429)
})

test('plain HTTP only valid on local loopback', () => {
  assert.throws(()=>createWeb({},'http://public.example','x'.repeat(43)))
  assert.throws(()=>createWeb({},'https://public.example','short'))
})

test('only owner can initialize once, key login disabled, password rotation revokes sessions', async t => {
  const {secret, request} = await fixture(t,true)
  const headers = {'tailscale-user-login':'owner@example.com'}
  const body = {password:secret}
  assert.equal((await request('/api/setup',body)).status,403)
  assert.match((await request('/',undefined,headers)).text,/data-setup/)
  assert.equal((await request('/api/setup',{password:'short'},headers)).status,400)
  const first = await request('/api/setup',body,headers)
  assert.equal(first.status,200)
  assert.equal((await request('/api/setup',body,headers)).status,403)
  assert.equal((await request('/api/login',{key:secret})).status,401)
  const second = await request('/api/login',body)
  const cookie = r => ({cookie:r.headers['set-cookie'][0].split(';')[0]})
  const next = 'new password for testing'
  assert.equal((await request('/api/password',{...body,next},cookie(first))).status,200)
  assert.equal((await request('/api/command',{command:'whatsapp_status'},cookie(second))).status,401)
  assert.equal((await request('/api/login',body)).status,401)
  assert.equal((await request('/api/login',{password:next})).status,200)
})

// Full authenticated loopback UI, a synthetic address book, no Baileys or cloud traffic.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomBytes } = require('node:crypto')
const { strict: assert } = require('node:assert')
const { chromium } = require('playwright')
const { createWeb } = require('./web')
const { passwordStore } = require('./password')
const { WhatsApp } = require('./server')
const { createPush } = require('./push')
async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twin-ui-'))
  process.env.MYTWIN_OWNER_FILE = path.join(dir, 'owner.local.json')
  process.env.MYTWIN_PROVIDER_FILE = path.join(dir, 'providers.env')
  process.env.MYTWIN_WORKER = path.resolve(__dirname, '../../target/release', process.platform === 'win32' ? 'mytwin.exe' : 'mytwin')
  for (const key of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OLLAMA_BASE_URL']) delete process.env[key]
  fs.writeFileSync(process.env.MYTWIN_PROVIDER_FILE, 'OLLAMA_BASE_URL=http://127.0.0.1:1/api/chat\n')
  const app = new WhatsApp(dir, {}, null)
  const a = '628000000000',
    b = '628000000001'
  app.addContact(a)
  app.addContact(b)
  app.push = createPush(app.assistant.memory.db, dir, async () => {})
  const pw = passwordStore(dir)
  let server
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || [
      path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
      '/usr/bin/chromium',
    ].find(file => fs.existsSync(file)),
    // Keep synthetic notifications in Chromium instead of the Windows notification center.
    args: process.platform === 'win32' ? ['--disable-features=NativeNotifications'] : [],
    headless: true,
  })
  const context = await browser.newContext({ viewport: { width: 320, height: 740 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 160))
  })
  page.setDefaultTimeout(15000)
  const screenshot = async (name) => {
    if (process.env.UI_SHOTS)
      await page.screenshot({ path: path.join(process.env.UI_SHOTS, name + '.png'), fullPage: true })
  }
  const click = (id) => page.locator('#' + id).click()
  const open = async (name) => {
    await click('more-pages')
    await page.locator('[data-page="' + name + '"]').click()
    await page.waitForSelector('#' + name + ':visible')
  }
  const fit = async (name) => {
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert(dimensions[0] <= dimensions[1], name + ' overflows ' + dimensions.join('/'))
  }
  try {
    // Reserve an ephemeral port, then create the origin with the selected port.
    const temp = require('node:net').createServer()
    await new Promise((r) => temp.listen(0, '127.0.0.1', r))
    const port = temp.address().port
    await new Promise((r) => temp.close(r))
    const origin = 'http://127.0.0.1:' + port
    server = createWeb(app, origin, pw)
    await new Promise((r) => server.listen(port, '127.0.0.1', r))
    // Grant only for the closed-page test, never request a real push subscription.
    let registrationId
    await page.goto(origin)
    const pass = randomBytes(24).toString('hex')
    await page.fill('#password', pass)
    await page.fill('#confirm-password', pass)
    await page.click('#login button')
    await page.waitForSelector('#home')
    await page.waitForFunction(() => !!status.assistant)
    await screenshot('mobile')
    await fit('home')
    await open('live')
    await page.fill('#inbox-search', b.slice(-5))
    await page.locator('.thread').click()
    await click('to-style')
    await page.waitForSelector('#style:visible')
    assert.equal(await page.inputValue('#contact-choice'), b)
    await page.fill('[name=name]', 'Teman Uji')
    await page.fill('[name=nickname]', 'Kak')
    await page.selectOption('[name=relationship]', 'teman')
    await page.click('#style .primary')
    await page.waitForFunction(() => status.contacts?.[1]?.name === 'Teman Uji')
    await click('to-brain')
    await click('new-fact')
    await page.fill('#fact-body', 'Hobi favorit adalah menggambar.')
    await page.selectOption('#fact-category', 'Kesukaan')
    await page.check('#fact-scope [value="' + b + '"]')
    await page.click('#fact-form button.primary')
    await page.waitForSelector('#facts-list article')
    await click('to-sim')
    assert.equal(await page.inputValue('#simulation-contact'), b)
    await page.fill('#simulation-input', 'Apa hobi favorit?')
    await click('run-simulation')
    await page.waitForSelector('#fix-sim:visible')
    assert.match(await page.textContent('#simulation-result'), /menggambar/)
    await click('fix-sim')
    await page.fill('#correction', 'Paling suka menggambar, Kak!')
    await click('compare-fix')
    await page.waitForFunction(() => document.querySelector('#after-fix').textContent.includes('Paling suka'))
    await page.click('#training-form button:not([type=button])')
    await page.waitForSelector('#training-list article')
    await click('to-sim')
    await page.fill('#simulation-input', 'Apa hobi favorit?')
    await click('run-simulation')
    await page.waitForSelector('#fix-sim:visible')
    assert.match(await page.textContent('#simulation-result'), /Paling suka/)
    await page.click('#simulation-dialog [data-close]')
    await page.locator('#dock [data-tab="live"]').click()
    assert.equal(await page.locator('#dock').getAttribute('data-index'), '1')
    await click('pause-chat')
    await page.waitForFunction(() => status.contacts[1].manual)
    assert.equal(app.assistant.memory.profile(':' + a).nickname, '')
    assert.equal(app.assistant.memory.profile(':' + a).corrections.length, 0)
    assert(!app.assistant.paused(a))
    console.log('C10 + pilih fakta, koreksi dan simulasi ulang lulus')
    await page.fill('#inbox-search', '')
    const send = (number, text, id) =>
      app.inbox.receive(
        {
          type: 'notify',
          messages: [
            {
              key: { remoteJid: number + '@s.whatsapp.net', id },
              messageTimestamp: Date.now() / 1000,
              message: { conversation: text },
            },
          ],
        },
        (item) => app.assistant.receive(item),
      )
    send(a, 'Halo!', 'synthetic1')
    send(b, 'Penting, yuk rapat besok jam 14.00', 'synthetic2')
    await page.evaluate(() => syncWhatsapp())
    await page.selectOption('#inbox-filter', 'Penting')
    assert.equal(await page.locator('.thread').count(), 1)
    await screenshot('inbox')
    console.log('Filter penting lulus')
    await open('report')
    await page.click('#report-list details:first-child summary')
    await page.locator('#report-list details:first-child button').first().click()
    await page.waitForSelector('#source-dialog[open]')
    await page.click('#source-dialog [data-close]')
    console.log('Sumber ringkasan lulus')
    await open('agenda')
    await click('new-event')
    await page.fill('#event-title', 'Catatan uji')
    await page.selectOption('#event-type', 'Tugas')
    await page.click('#event-form .primary')
    await page.waitForFunction(() =>
      document.querySelector('#events-list').textContent.includes('Catatan uji'),
    )
    console.log('Agenda lulus')
    await open('preferences')
    await page.selectOption('#theme', 'dark')
    await page.check('#local-only')
    await page.click('#personal-settings button')
    await page.waitForSelector('html[data-theme=dark]')
    for (const width of [768, 1024, 1440, 320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 860 })
      for (const name of [
        'home',
        'live',
        'whatsapp',
        'agenda',
        'report',
        'brain',
        'style',
        'memory',
        'training',
        'preferences',
        'modes',
        'system',
        'analytics',
        'history',
        'owner',
      ]) {
        await page.evaluate((name) => openPage(name), name)
        await page.waitForSelector('#' + name + ':visible')
        if (name === 'brain') await click('new-fact')
        if (name === 'agenda') await click('new-event')
        await fit(name)
        if (width === 1440 && ['live', 'home'].includes(name)) {
          await page.waitForTimeout(450)
          await page.waitForTimeout(800)
          await screenshot('desktop-' + name)
        }
      }
      console.log(width + ' px lulus')
    }
    assert.deepEqual(errors, [])
    const sw = await page.evaluate(async () => (await navigator.serviceWorker.ready).active.state)
    assert.equal(sw, 'activated')
    assert.equal(await page.evaluate(async () => (await caches.keys()).length), 0)
    console.log('Service worker aktif tanpa cache privat')
    const alert = app.status().assistant.latestAlert
    assert.match(alert.tag, /^[a-f0-9]{24}$/)
    await context.grantPermissions(['notifications'], { origin })
    const observer = await context.newPage()
    const cdp = await context.newCDPSession(observer)
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      for (const r of registrations) if (r.scopeURL === origin + '/') registrationId = r.registrationId
    })
    await cdp.send('ServiceWorker.enable')
    await observer.waitForTimeout(400)
    assert(registrationId, 'Registrasi service worker tidak ditemukan')
    await page.close()
    assert.equal(context.pages().filter((t) => t.url().startsWith(origin)).length, 0)
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin,
      registrationId,
      data: JSON.stringify({ tag: alert.tag, text: 'private' }),
    })
    await observer.waitForTimeout(1200)
    const check = await context.newPage()
    await check.goto(origin + '/#inbox')
    await check.waitForSelector('#live:visible')
    await check.waitForTimeout(2100)
    const notices = await check.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.tag, n.title, n.body]),
    )
    assert.deepEqual(notices, [
      ['mytwin-' + alert.tag, 'MyTwin', 'Ada pembaruan. Buka MyTwin untuk melihatnya.'],
    ])
    console.log('Push sintetis CDP diterima saat halaman ditutup')
  } catch (e) {
    if (page.isClosed()) throw e
    await screenshot('failure')
    console.error(
      'Terakhir',
      await page.evaluate(() => [
        document.querySelector('#nav-title')?.textContent,
        document.querySelector('#toast')?.textContent,
        document.querySelector('#scope')?.textContent,
      ]),
    )
    throw e
  } finally {
    await browser.close()
    server?.close()
    app.stop()
    app.assistant.memory.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})

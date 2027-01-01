"""Run with xvfb-run -a python3 desktop/tests/ui.py. No Tauri or WhatsApp connection."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import GLib, Gtk, WebKit2

root = Path(__file__).resolve().parents[1]
csp = json.loads((root / 'tauri.conf.json').read_text())['app']['security']['csp']
html = (root / 'ui/index.html').read_text().replace(
    '<head>', f'<head><meta http-equiv="Content-Security-Policy" content="{csp}">'
).replace('<script src="app.js"></script>', '''
<script src="mock.js"></script>
<script src="app.js"></script>
''').replace('</body>', '<script src="test.js"></script></body>')

mock = """
let savedConfig = {relationship:'teman', keywords:'', corrections:[], example:'', period:'hari kerja', from:'14:00', until:'16:00', activity:'focus'}
let savedOwner = {identity:'Pemilik uji', private:{birth:'Rahasia'}}
const fixture = {
  connection: 'idle', allowedNumber: '', messages: [], selfContact: false,
  assistant: { mode:'available', version:'1', model:'qwen2.5:1.5b', armed:false, preview:'Pesan teks diproses otomatis.' }
}
window.__TAURI__ = { core: { async invoke(command, args) {
  if (command === 'assistant') {
    if (args.op === 'mode') {
      fixture.assistant.mode = args.data.mode
      fixture.assistant.armed = ['busy','gaming'].includes(args.data.mode)
      fixture.assistant.version = String(Number(fixture.assistant.version) + 1)
      return {...fixture.assistant}
    }
    if (args.op === 'takeover') {
      fixture.assistant.armed = false
      fixture.assistant.notice = 'Kendali manual aktif.'
      return {...fixture.assistant}
    }
    if (args.op === 'brain') return {facts:[],categories:['Identitas']}
    if (args.op === 'events') return []
    if (args.op === 'daily') return {day:'2027-01-01',incoming:[],accepted:[],important:[],problems:[],agenda:[],pending:[]}
    if (args.op === 'providers') return {keys:[],usage:[]}
    if (args.op === 'photo') return ''
    if (args.op === 'owner') return {owner:savedOwner, revision:'test'}
    if (args.op === 'saveOwner') { savedOwner = args.data.owner; return {...fixture.assistant} }
    if (args.op === 'save') savedConfig = args.data.config
    if (args.op === 'profile') return { ...fixture.assistant, number: fixture.allowedNumber, config:{ memory:false, days:7, tone:'santai', start:'22:00', end:'06:00', schedule:false, seconds:2, length:'singkat', emoji:'sesekali', nickname:'', facts:'', preferences:'', model:'qwen2.5:1.5b', vision:'moondream:latest', notify:true, ...savedConfig } }
    if (args.op === 'monitor') return { online:true, total:1000, free:300, models:[], running:[], whisper:false }
    if (args.op === 'history') return { number:fixture.allowedNumber, rows:[], stats:[], summary:'' }
    if (args.op === 'simulate') return 'job1'
    if (args.op === 'job') return { id:'job1', done:true, result:'[Asisten AI] Hasil uji lokal.' }
    if (args.op === 'speak' || args.op === 'raw') return 'ok'
    if (args.op === 'save' || args.op === 'clear' || args.op === 'review') return {...fixture.assistant}
    throw Error(args.op)
  }
  if (command === 'whatsapp_start') {
    fixture.connection = 'open'
    fixture.allowedNumber = args.number
    fixture.selfContact = false
    fixture.messages = [{id:'first', text:'Halo', state:'ready', kind:null, analyzed:false, reason:'Menunggu AI…'}]
  } else if (command === 'whatsapp_pair') {
    fixture.connection = 'pairing'
    fixture.pairingCode = 'ABCD1234'
    fixture.allowedNumber = args.number
    fixture.selfContact = false
  } else if (command === 'whatsapp_stop') {
    fixture.messages = []
    fixture.connection = 'idle'
  } else if (command !== 'whatsapp_status') throw Error(command)
  return JSON.parse(JSON.stringify(fixture))
} } }
"""

test = """
async function runTest() {
  function check(ok, label) { if (!ok) throw Error(label) }
  const tick = () => new Promise(resolve => setTimeout(resolve, 25))
  const get = id => document.getElementById(id)
  await tick()
  const chartBounds = document.querySelector('.chart').getBoundingClientRect()
  check(Math.abs(chartBounds.height - chartBounds.width) < 2, 'round chart')
  check(chartBounds.bottom <= document.querySelector('.legend').getBoundingClientRect().top, 'legend layout')
  for (const button of document.querySelectorAll('[data-page]')) {
    button.click()
    await tick()
    check(!get(button.dataset.page).hidden, button.dataset.page)
  }
  document.querySelector('[data-page=home]').click()
  get('guide-button').click()
  check(get('guide').open, 'guide')
  get('guide').querySelector('[data-close]').click()
  check(!get('draft-button') && !get('send-confirm') && !get('whatsapp-send'), 'no draft workflow')
  get('settings-button').click()
  allowedNumber.value = '628000000000'
  whatsappForm.dispatchEvent(new Event('submit', {bubbles:true, cancelable:true}))
  await tick()
  check(status.connection === 'open' && status.allowedNumber === '628000000000', 'WhatsApp session')
  get('settings').querySelector('[data-close]').click()
  check(!get('arm') && !get('auto-consent'), 'single switch')
  busy.click()
  await tick()
  check(status.assistant.armed, 'busy activates AI ' + get('feedback').textContent)
  const card = document.querySelector('[data-id="first"]')
  card.click()
  check(status.assistant.armed && messageInput.value === 'Halo', 'viewing does not take over')
  fixture.messages[0].state = 'sent'
  fixture.messages[0].reply = '[Asisten AI] Hai!'
  fixture.messages[0].reason = 'Balasan AI terkirim'
  await syncWhatsapp()
  check(get('reply-output').textContent === '[Asisten AI] Hai!', 'sent AI reply is displayed')
  await openPage('live')
  check(get('live-list').textContent.includes('Hai!'), 'live inbox')
  get('live-list').querySelector('button').click()
  await tick()
  check(get('question').value === 'Halo' && get('correction').value === 'Hai!', 'train from inbox')
  get('correction').value = 'Halo juga!'
  get('training-form').querySelector('.primary:not([type=button])').click()
  await tick()
  check(get('training-list').textContent.includes('Halo juga!'), 'saved correction')
  await openPage('owner')
  document.querySelector('[data-owner=identity]').value = 'Nama baru'
  get('owner-form').querySelector('button').click()
  await tick()
  check(savedOwner.identity === 'Nama baru' && savedOwner.private.birth === 'Rahasia', 'owner fields')
  await openPage('home')
  get('takeover').click()
  await tick()
  check(!status.assistant.armed, 'manual takeover')
  get('simulate').click()
  check(get('simulation-dialog').open, 'local test dialog')
  get('practice').open = true
  get('attempt').value = 'Bisa banget!'
  get('advance').click()
  check(get('coach').textContent.includes('Petunjuk'), 'offer a retry')
  get('attempt').value = 'Belum pasti, tunggu kabarnya ya'
  get('advance').click()
  get('attempt').value = 'Jam berapa rencananya?'
  get('advance').click()
  check(get('advance').disabled && !get('adopt').hidden, 'review a completed exercise')
  get('role').selectedIndex = 1
  get('role').dispatchEvent(new Event('change'))
  check(!get('advance').disabled && get('adopt').hidden, 'switch roles safely')
  get('practice').open = false
  get('simulation-input').value = 'Apa kabar?'
  get('run-simulation').click()
  await new Promise(resolve => setTimeout(resolve, 850))
  check(get('simulation-result').textContent.includes('Hasil uji'), 'local simulation response')
  get('simulation-dialog').close()
  get('settings-button').click()
  fixture.connection = 'qr'
  fixture.qrDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  await syncWhatsapp()
  await tick()
  check(get('wa-page-qr').offsetWidth > 0 && get('wa-page-qr').naturalWidth === 1, 'CSP data image')
  get('pairing-number').value = '628000000001'
  get('whatsapp-pair').click()
  await tick()
  check(status.connection === 'pairing' && get('pairing-help').textContent.includes('ABCD1234'), 'pairing code')
}
runTest().then(() => { document.title = 'PASS' }).catch(e => { document.title = 'FAIL ' + e })
"""

result = 'Timeout'
def changed(view, prop):
    global result
    if (view.get_title() or '').startswith(('PASS', 'FAIL')):
        result = view.get_title()
        Gtk.main_quit()

with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    for asset in (root / 'ui').iterdir():
        if asset.suffix in ('.css', '.svg', '.js'):
            (folder / asset.name).write_bytes(asset.read_bytes())
    for name, content in [('index.html', html), ('mock.js', mock), ('test.js', test)]:
        (folder / name).write_text(content)
    window = Gtk.Window()
    view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
    window.add(view)
    window.set_default_size(1180, 760)
    window.show_all()
    view.connect('notify::title', changed)
    view.load_uri((folder / 'index.html').as_uri())
    GLib.timeout_add_seconds(15, Gtk.main_quit)
    Gtk.main()
    window.destroy()
print(result)
raise SystemExit(result != 'PASS')

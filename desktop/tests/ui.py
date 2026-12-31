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
<script src="dashboard.js"></script>
<script src="test.js"></script>''')

mock = """
const fixture = { connection: 'idle', allowedNumber: '', messages: [] }
fixture.assistant = { mode:'available', version:'1', model:'qwen2.5:1.5b' }
const sent = []
let resumeDraft
window.__TAURI__ = { core: { async invoke(command, args) {
  if (command === 'assistant') {
    if (args.op === 'mode') {
      fixture.assistant.mode = args.data.mode
      return {...fixture.assistant}
    }
    if (args.op === 'profile') return { ...fixture.assistant, number: fixture.allowedNumber, config:{ days:7, tone:'santai', start:'22:00', end:'06:00', minutes:15, length:'singkat', emoji:'sesekali', nickname:'', facts:'', preferences:'', model:'qwen2.5:1.5b', vision:'moondream:latest' } }
    if (args.op === 'monitor') return { total: 1000, free: 300, models: [], running: [] }
    if (args.op === 'history') return { number: fixture.allowedNumber, rows:[], stats:[] }
    throw Error(args.op)
  }
  if (command === 'whatsapp_start') {
    fixture.connection = 'open'
    fixture.allowedNumber = args.number
    fixture.messages = [{id: 'first', text: 'Halo', state: 'ready'}]
  } else if (command === 'whatsapp_draft') {
    if (args.id !== 'first') throw Error('wrong source')
    if (window.delayDraft) await new Promise(resolve => { resumeDraft = resolve })
    return {id: args.id, number: fixture.allowedNumber, text: '[Asisten AI] Hai!', token: 'once'}
  } else if (command === 'draft') {
    return '[Asisten AI] Simulasi'
  } else if (command === 'whatsapp_send') {
    sent.push(args)
    fixture.messages.find(m => m.id === 'first').state = 'sent'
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
  const tick = () => new Promise(resolve => setTimeout(resolve, 20))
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
  get('simulate').click()
  check(messageInput.value && whatsappSend.disabled, 'sample')
  get('reset-button').click()
  check(!messageInput.value, 'clear')
  get('settings-button').click()
  check(get('settings').open, 'settings')
  fixture.selfContact = true
  fixture.connection = 'open'
  fixture.allowedNumber = '628000000009'
  await syncWhatsapp()
  check(!get('self-warning').hidden && get('reply-mode').textContent === 'Ganti nomor', 'own number warning')
  get('settings').querySelector('[data-close]').click()
  await tick()
  get('reply-mode').click()
  check(get('settings').open, 'fix contact')
  fixture.selfContact = false
  allowedNumber.value = '628000000000'
  whatsappStart.click()
  await tick()
  get('settings').querySelector('[data-close]').click()
  check(get('self-warning').hidden && get('reply-mode').textContent === 'Manual', 'manual by default')
  check(get('total').textContent === '1', 'total')
  check(document.querySelector('[data-kind=ready] b').textContent === '1', 'ready count')
  busy.click()
  await tick()
  const choose = () => document.querySelector('[data-id="first"]').click()
  choose()
  check(messageInput.value === 'Halo', 'select')
  draftButton.click()
  await tick()
  whatsappSend.click()
  check(sendConfirm.open && get('recipient').textContent === '+628000000000', 'recipient')
  check(get('preview').textContent === '[Asisten AI] Hai!', 'preview')
  fixture.messages.unshift({ id: 'new', text: 'Baru', state: 'ready' })
  await syncWhatsapp()
  check(get('original').textContent === 'Halo' && sendConfirm.open, 'stable confirmation')
  sendConfirm.querySelector('[value=cancel]').click()
  check(!sent.length && !sendConfirm.open, 'cancel')
  whatsappSend.click()
  sendConfirm.close()
  check(!sent.length, 'dismiss')
  busy.click()
  await tick()
  check(whatsappSend.disabled, 'busy off')
  busy.click()
  await tick()
  draftButton.click()
  await tick()
  messageInput.value = 'Contoh'
  messageInput.dispatchEvent(new Event('input'))
  draftButton.click()
  await tick()
  check(whatsappSend.disabled && draftOutput.textContent.includes('Simulasi'), 'manual')
  choose()
  draftButton.click()
  await tick()
  whatsappSend.click()
  fixture.connection = 'retry'
  await syncWhatsapp()
  check(!sendConfirm.open && whatsappSend.disabled && !sent.length, 'connection lost')
  fixture.connection = 'open'
  await syncWhatsapp()
  choose()
  window.delayDraft = true
  draftButton.click()
  await tick()
  allowedNumber.value = '628000000001'
  allowedNumber.dispatchEvent(new Event('input'))
  resumeDraft()
  await tick()
  check(whatsappSend.disabled && !draftOutput.textContent.includes('Hai!'), 'stale response')
  allowedNumber.value = fixture.allowedNumber
  allowedNumber.dispatchEvent(new Event('input'))
  window.delayDraft = false
  choose()
  draftButton.click()
  await tick()
  whatsappSend.click()
  get('confirm-send').click()
  await tick()
  check(JSON.stringify(sent) === '[{"token":"once"}]' && whatsappSend.disabled, 'single send')
  check(document.querySelector('[data-kind=sent] b').textContent === '1', 'sent count')
  get('settings-button').click()
  stopButton.click()
  await tick()
  check(!whatsappInbox.querySelector('button') && stopButton.hidden, 'stop')
  fixture.connection = 'qr'
  fixture.qrDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  await syncWhatsapp()
  await tick()
  check(whatsappQr.offsetWidth > 0 && whatsappQr.naturalWidth === 1, 'CSP data image')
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
    for name, content in [('index.html', html), ('mock.js', mock), ('test.js', test),
                          ('app.js', (root / 'ui/app.js').read_text())]:
        (folder / name).write_text(content)
    window = Gtk.Window()
    view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
    window.add(view)
    window.set_default_size(1180, 760)
    window.show_all()
    view.connect('notify::title', changed)
    view.load_uri((folder / 'index.html').as_uri())
    GLib.timeout_add_seconds(12, Gtk.main_quit)
    Gtk.main()
    window.destroy()
print(result)
raise SystemExit(result != 'PASS')

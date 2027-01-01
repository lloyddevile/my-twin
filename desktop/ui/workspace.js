function loadOwner({ owner, revision }) {
  const form = byId('owner-form')
  form.dataset.revision = revision
  for (const field of form.querySelectorAll('[data-owner]')) field.value = owner[field.dataset.owner] || ''
  for (const field of form.querySelectorAll('[data-private]')) field.value = owner.private?.[field.dataset.private] || ''
}

function drawContacts(numbers = []) {
  const list = byId('contact-list')
  list.replaceChildren(...numbers.map(number => {
    const row = element('div', '', 'bubble')
    row.append(buttonCopy(contactName(contacts().find(c=>c.number===number)),()=>{activeContact=number;return openPage('style')}))
    const remove = element('button', 'Hapus', 'inline-action')
    remove.onclick = async () => {
      try {
        await syncWhatsapp('whatsapp_remove_contact', { number })
        drawContacts(status.allowedNumbers || [])
      } catch (error) { toast(error) }
    }
    row.append(remove)
    return row
  }))
  if (!numbers.length) list.append(element('p', 'Belum ada kontak AI.', 'hint'))
}

byId('contact-form').onsubmit = async event => {
  event.preventDefault()
  const input = byId('contact-number')
  try {
    activeContact=input.value.trim()
    await syncWhatsapp('whatsapp_add_contact', { number: input.value.trim() })
    input.value = ''
    drawContacts(status.allowedNumbers || [])
  } catch (error) { toast(error) }
}

byId('wa-pair-page').onclick = async () => {
  const input = byId('wa-account-number')
  try {
    const next = await syncWhatsapp('whatsapp_pair', { account: input.value.trim() })
    byId('wa-pair-code').textContent = next.pairingCode
      ? 'Pairing code: ' + next.pairingCode + '. Masukkan di WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon.'
      : 'Menunggu pairing code…'
  } catch (error) { toast(error) }
}

byId('wa-start-qr').onclick = async () => {
  try {
    await syncWhatsapp('whatsapp_start')
    byId('wa-pair-code').textContent = 'Menunggu QR WhatsApp…'
  } catch (error) { toast(error) }
}

byId('wa-stop-page').onclick = async () => {
  try { await syncWhatsapp('whatsapp_stop') } catch (error) { toast(error) }
}

byId('owner-form').onsubmit = event => {
  event.preventDefault()
  const form = event.currentTarget
  const owner = { private: {} }
  for (const field of form.querySelectorAll('[data-owner]')) owner[field.dataset.owner] = field.value
  for (const field of form.querySelectorAll('[data-private]')) owner.private[field.dataset.private] = field.value
  commit('saveOwner', { owner, revision: form.dataset.revision })
}

function drawLive(state) {
  threads(state)
  const metrics = [
    ['WhatsApp', byId('connection-label').textContent],
    ['Pesan penting', String(status.messages.filter(item => item.important).length)],
    ['Kendali', state.armed ? 'Otomatis' : 'Manual'],
    ['Mode · ' + (selectedContact()?.relationship || 'umum'), modes[state.mode] || '—'],
    ['Antrean', String(state.queued || 0)],
    [state.processing ? 'Sedang memproses' : 'Respons terakhir', state.latency == null ? '—' : state.latency + ' ms']
  ]
  byId('live-stats').replaceChildren(...metrics.map(([label, value]) => {
    const card = element('div', label)
    card.append(element('b', value))
    return card
  }))
  const list = byId('live-list')
  const key = JSON.stringify([selectedNumber(), state.emergency?.id, status.messages])
  if (list.renderKey === key && list.childElementCount) return
  list.renderKey = key
  const number = selectedNumber()
  list.replaceChildren(...status.messages.filter(m=>(m.number||status.allowedNumber)===number).map(message => {
    const card = element('article', '', 'bubble')
    if (message.important) card.classList.add('urgent')
    const time = Number.isFinite(message.timestamp) ?
      timeLabel(message.timestamp) + ' · ' : ''
    card.append(element('strong',contactName(selectedContact())+(message.important?' · Penting':'')))
    card.append(element('small', time + (message.reason || labels[message.delivery||message.state] || 'Masuk')))
    card.append(element('p', message.text))
    if(message.kind&&!message.analyzed)card.append(buttonCopy('Analisis lokal',()=>analyzeMessage(message)))
    if (message.reply) {
      card.append(element('p', message.reply, 'ai-reply'))
      if ((message.number || number) !== number) return card
      const train = element('button', 'Koreksi balasan', 'inline-action')
      train.onclick = async () => {
        await openPage('training')
        if (page !== 'training' || profile?.number !== number || byId('training').hidden) return
        fillTraining(message.text, message.reply)
      }
      card.append(train)
    }
    return card
  }))
  if (!list.childElementCount) list.append(element('p', 'Belum ada pesan pada sesi ini.', 'hint'))
}

byId('manual').onclick = async () => {
  try{await api('takeover');await syncWhatsapp();toast('Semua chat diambil alih.')}catch(e){toast(e)}
}
byId('inspect-alert').onclick = async () => {
  await openPage('live')
  byId('live-list').querySelector('.urgent')?.scrollIntoView({ block: 'center' })
}

function fillTraining(question, answer) {
  byId('question').value = question.slice(0, 240)
  byId('draft').textContent = answer
  byId('correction').value = answer.replace(/^\[Asisten AI\]\s*/, '').replace(/\s*✦$/, '').slice(0, 240)
  if (question.length > 240 || answer.length > 240) toast('Contoh dipotong. Periksa kembali sebelum menyimpan.')
  byId('correction').focus()
}

function drawTraining(pairs) {
  byId('training-count').textContent = 'Contoh tersimpan · ' + pairs.length + '/12'
  byId('training-list').replaceChildren(...pairs.map(({ prompt, answer }, index) => {
    const card = element('article', '', 'bubble')
    const edit = element('button', 'Gunakan contoh', 'inline-action')
    edit.onclick = () => fillTraining(prompt, answer)
    const remove = element('button', 'Hapus', 'inline-action')
    remove.onclick = () => savePairs(pairs.filter((_, i) => i !== index))
    card.append(element('p', prompt), element('p', answer, 'ai-reply'), edit, remove)
    return card
  }))
}

function savePairs(corrections) {
  return commit('save', { config: { ...profile.config, corrections } })
}

byId('training-form').onsubmit = event => {
  event.preventDefault()
  const prompt = byId('question').value.trim()
  const answer = byId('correction').value.trim()
  if (!prompt || !answer) return toast('Isi pesan dan balasan.')
  const pairs = (profile.config.corrections || []).filter(p => p.prompt.toLowerCase() !== prompt.toLowerCase())
  savePairs([...pairs, { prompt, answer }])
}

byId('try-answer').onclick = async () => {
  const version = pageVersion
  const text = byId('question').value.trim()
  if (!text) return toast('Tulis pesan contoh dulu.')
  const button = byId('try-answer')
  button.disabled = true
  byId('draft').textContent = 'Menunggu alur AI…'
  try {
    const job = await runJob('simulate', { ...scope(), text, asContact: true })
    if (version === pageVersion && byId('question').value.trim() === text) {
      byId('draft').textContent = job.result
      byId('draft').title=job.via||''
      if (!byId('correction').value) fillTraining(text, job.result)
    }
  } catch (error) {
    if (version === pageVersion) byId('draft').textContent = String(error)
  } finally { button.disabled = false }
}
byId('question').oninput = () => { byId('draft').textContent = '' }

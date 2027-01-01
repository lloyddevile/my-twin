const { randomUUID } = require('node:crypto')

function directNumber(key) {
  const jid = /^\d+(?::\d+)?@lid$/.test(key?.remoteJid) ? key.remoteJidAlt : key?.remoteJid
  return /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(jid)?.[1] || ''
}

// sendMessage resolves on socket write. Listen before writing so even a fast
// server ACK is observed. This never waits for approval or a read receipt.
async function sendText(socket, jid, text, messageId) {
  const event = 'CB:ack,class:message'
  let finish, timer
  const ack = new Promise(resolve => { finish = resolve })
  const onAck = ({ attrs }) => {
    if (attrs?.id === messageId) finish(attrs.error || 'ok')
  }
  const onClose = () => finish('closed')
  socket.ws.on(event, onAck)
  socket.ws.on('close', onClose)
  try {
    await socket.sendMessage(jid, { text }, { messageId })
    timer = setTimeout(() => finish('timeout'), 20000)
    const result = await ack
    if (result === 'closed' || result === 'timeout') throw new Error('Belum ada tanda terima server WhatsApp')
    if (result !== 'ok') {
      const error = new Error('WhatsApp menolak pesan')
      error.data = { serverCode: Number(result), node: 'ack' }
      throw error
    }
  } finally {
    clearTimeout(timer)
    socket.ws.off(event, onAck)
    socket.ws.off('close', onClose)
  }
}

function validNumber(number) {
  return typeof number === 'string' && /^[1-9][0-9]{7,14}$/.test(number)
}

function normalizeNumbers(numbers) {
  const values = Array.isArray(numbers) ? numbers : [numbers]
  return [...new Set(values.filter(validNumber))]
}

function messageText(message) {
  return message?.conversation || message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption || message?.videoMessage?.caption
}

class Inbox {
  constructor(numbers = []) {
    this.setNumbers(numbers)
    this.messages = []
  }

  setNumbers(numbers) {
    this.numbers = normalizeNumbers(numbers)
    this.number = this.numbers[0] || ''
  }

  addNumber(number) {
    if (!validNumber(number)) throw new Error('Masukkan 8–15 digit dengan kode negara.')
    if (!this.numbers.includes(number)) this.numbers.push(number)
    this.number ||= number
    return this.numbers
  }

  removeNumber(number) {
    this.numbers = this.numbers.filter(value => value !== number)
    this.number = this.numbers[0] || ''
    this.messages = this.messages.filter(item => item.number !== number)
    return this.numbers
  }

  hasNumber(number) {
    return this.numbers.includes(number)
  }

  reset(numbers = this.numbers) {
    this.setNumbers(numbers)
    this.messages = []
  }

  receive({ type, messages }, onReceive = () => {}) {
    if (!this.numbers.length || type !== 'notify') return
    for (const { key, message, messageTimestamp } of messages) {
      const number = directNumber(key)
      if (!key?.id || key.fromMe || !this.hasNumber(number)) continue
      const kind = ['audio', 'image', 'video'].find(type => message?.[type + 'Message'])
      const caption = messageText(message)
      const text = caption || ({ audio: 'Pesan suara', image: 'Foto', video: 'Video' })[kind]
      if (typeof text !== 'string' || !text.trim()) continue
      if (this.messages.some(item => item.number === number && item.key.id === key.id)) continue
      const item = { id: randomUUID(), number, key, text, state: 'ready', kind, caption,
        timestamp: Number(messageTimestamp) * 1000, message: kind ? message : undefined }
      this.messages.unshift(item)
      onReceive(item)
      if (this.messages.length > 50) this.messages.pop()
    }
  }

  list() {
    return this.messages.map(({ id, number, text, state, kind, analysis, reply, reason, timestamp, important }) =>
      ({ id, number, text, state, kind, reply, reason, timestamp, important, analyzed: !!analysis }))
  }

  source(id) {
    const item = this.messages.find(message => message.id === id)
    if (!item || item.state !== 'ready' || !this.hasNumber(item.number)) {
      throw new Error('Pesan tidak tersedia. Pilih kembali dari kotak masuk.')
    }
    return item
  }

  async send(item, text, socket) {
    if (this.source(item.id) !== item || !/\S ✦$/.test(text)) {
      throw new Error('Jawaban tidak valid.')
    }
    item.state = 'sending'
    item.reason = 'Mengirim ke WhatsApp…'
    try {
      await sendText(socket, item.key.remoteJid, text, item.sendMessageId)
      item.state = 'sent'
      item.reply = text
      item.reason = 'Balasan AI terkirim'
    } catch (error) {
      item.state = 'unknown'
      const status = error?.output?.statusCode ?? error?.statusCode
      const code = typeof error?.code === 'string' ? error.code :
        status != null ? 'HTTP ' + status :
          typeof error?.name === 'string' && error.name !== 'Error' ? error.name : ''
      const serverCode = Number.isFinite(error?.data) ? error.data : error?.data?.serverCode
      const stanza = error?.data && typeof error.data === 'object'
        ? [error.data.node, error.data.xmlns, error.data.type].filter(Boolean).join('/') : ''
      const message = typeof error?.message === 'string'
        ? error.message.replace(/\+?\d{8,15}/g, '[nomor]').slice(0, 90) : ''
      const context = [
        Number.isFinite(serverCode) ? 'kode stanza ' + serverCode : '',
        stanza ? 'tahap ' + stanza : ''
      ].filter(Boolean).join(', ')
      const stanzaCode = context ? ' (' + context + ')' : ''
      console.warn('MyTwin WA: send failed', Number(serverCode) || Number(status) || 'unknown')
      const detail = code && message ? code + stanzaCode + ': ' + message :
        code + stanzaCode || message || 'WhatsApp'
      item.reason = 'Pengiriman gagal atau belum terkonfirmasi (' + detail + '). Mode Sibuk tetap aktif.'
      throw new Error(item.reason)
    }
  }
}

module.exports = { Inbox, validNumber, normalizeNumbers, directNumber }

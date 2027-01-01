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
    const write = socket.sendMessage(jid, { text }, { messageId })
    timer = setTimeout(() => finish('timeout'), 20000)
    const result = await Promise.race([ack, Promise.resolve(write).then(() => ack)])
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
    if (!this.numbers.includes(this.number)) this.number = this.numbers[0] || ''
  }

  addNumber(number) {
    if (!validNumber(number)) throw new Error('Masukkan 8–15 digit dengan kode negara.')
    if (!this.numbers.includes(number)) this.numbers.push(number)
    this.number ||= number
    return this.numbers
  }

  removeNumber(number) {
    this.numbers = this.numbers.filter(value => value !== number)
    if (!this.numbers.includes(this.number)) this.number = this.numbers[0] || ''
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
      if (onReceive(item) === false) this.messages.shift()
      if (this.messages.length > 50) this.messages.pop()
    }
  }

  list() {
    return this.messages.map(({ id, number, text, state, kind, analysis, reply, reason, timestamp, important, delivery, parent }) =>
      ({ id, number, text, state, kind, reply, reason, timestamp, important, delivery, parent, analyzed: !!analysis }))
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
    item.reply = text
    this.onDelivery?.(item.sendMessageId,'sending')
    item.state = 'sending'
    item.reason = 'Mengirim ke WhatsApp…'
    try {
      await sendText(socket, item.key.remoteJid, text, item.sendMessageId)
      item.state = 'sent'
      item.reply = text
      this.onDelivery?.(item.sendMessageId,'sent')
      if (!item.delivery) item.reason = 'Diterima server'
    } catch (error) {
      if (item.state === 'sent') return
      const rejected = error?.data?.node === 'ack'
      this.onDelivery?.(item.sendMessageId,rejected?'rejected':'unknown')
      item.state = 'unknown'
      item.delivery = rejected ? 'rejected' : 'unknown'
      const code = Number(error?.data?.serverCode)
      item.reason = (rejected ? 'Ditolak WhatsApp' + (Number.isInteger(code) && code < 10000 ? ' (' + code + ')' : '') :
        'Pengiriman belum diketahui') + '. Tidak dikirim ulang.'
      throw new Error(item.reason)
    }
  }
}

module.exports = { Inbox, validNumber, normalizeNumbers, directNumber }

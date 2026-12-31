const { randomUUID } = require('node:crypto')

function validNumber(number) {
  return typeof number === 'string' && /^[1-9][0-9]{7,14}$/.test(number)
}

function messageText(message) {
  return message?.conversation || message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption || message?.videoMessage?.caption
}

class Inbox {
  constructor(number = '') {
    this.number = validNumber(number) ? number : ''
    this.messages = []
  }

  reset(number) {
    this.number = validNumber(number) ? number : ''
    this.messages = []
  }

  receive({ type, messages }, onReceive = () => {}) {
    if (!this.number || type !== 'notify') return
    for (const { key, message, messageTimestamp } of messages) {
      if (!key?.id || key.fromMe || key.remoteJid !== this.number + '@s.whatsapp.net') continue
      const kind = ['audio', 'image', 'video'].find(type => message?.[type + 'Message'])
      const caption = messageText(message)
      const text = caption || ({ audio: 'Pesan suara', image: 'Foto', video: 'Video' })[kind]
      if (typeof text !== 'string' || !text.trim()) continue
      if (this.messages.some(item => item.key.id === key.id)) continue
      // A local ID expires on disconnect or contact change, even on redelivery.
      const item = { id: randomUUID(), key, text, state: 'ready', kind, caption,
        timestamp: Number(messageTimestamp) * 1000, message: kind ? message : undefined }
      this.messages.unshift(item)
      onReceive(item)
      if (this.messages.length > 50) this.messages.pop()
    }
  }

  list() {
    return this.messages.map(({ id, text, state, kind, analysis, reply, reason }) => ({ id, text, state, kind, reply, reason, analyzed: !!analysis }))
  }

  source(id) {
    const item = this.messages.find(message => message.id === id)
    if (!this.number || !item || item.state !== 'ready' ||
        item.key.remoteJid !== this.number + '@s.whatsapp.net') {
      throw new Error('Pesan tidak tersedia. Pilih kembali dari kotak masuk.')
    }
    return item
  }

  async send(item, text, socket, simulation = false) {
    if (this.source(item.id) !== item || !/^\[Asisten AI\] \S/.test(text)) {
      throw new Error('Jawaban tidak valid.')
    }
    item.state = 'sending'
    item.reason = 'Mengirim ke WhatsApp…'
    try {
      if (simulation) {
        item.state = 'simulated'
        item.reply = text
        item.reason = 'Simulasi: balasan tidak dikirim ke WhatsApp.'
        return
      }
      await socket.sendMessage(item.key.remoteJid, { text })
      item.state = 'sent'
      item.reply = text
      item.reason = 'Balasan AI terkirim'
    } catch {
      item.state = 'unknown'
      item.reason = 'Pengiriman belum terkonfirmasi. Periksa WhatsApp.'
      throw new Error(item.reason)
    }
  }
}

module.exports = { Inbox, validNumber }

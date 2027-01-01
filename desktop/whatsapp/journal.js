const { DateTime } = require('luxon')
const { localMode } = require('./knowledge')
const labels = {
  created: 'Balasan dibuat',
  sending: 'Mengirim',
  unknown: 'Belum diketahui',
  rejected: 'Ditolak WhatsApp',
  sent: 'Diterima server',
  delivered: 'Sampai ke perangkat',
  read: 'Dibaca',
}
const stages = Object.keys(labels)
function important(text, keywords = '') {
  const lower = text.toLowerCase().replace(/(?:tidak|nggak|gak|tak) (?:urgent|penting|mendesak)/g, '')
  return (
    /\b(darurat|kecelakaan|bahaya|mendesak|urgent|segera|penting|secepatnya|sesak napas|terancam)\b|(?:deadline|tenggat).*(?:ini|menit|jam)|tolong.*(?:rumah sakit|cepat|sekarang)/i.test(
      lower,
    ) || keywords.split(',').some((w) => w.trim() && lower.includes(w.trim().toLowerCase()))
  )
}
function candidate(text, dt) {
  const type = /deadline|tenggat|paling lambat/i.test(text)
    ? 'Tenggat'
    : /tindak lanjut|follow up|kabari|ingatkan|hubungi/i.test(text)
      ? 'Tindak lanjut'
      : /tugas|tolong (buat|bawa|kirim)|kumpul|kerjakan/i.test(text)
        ? 'Tugas'
        : /rapat|jadwal|ketemu|kuliah|undang|meeting|acara/i.test(text)
          ? 'Agenda'
          : null
  if (!type) return
  const clock =
    text.match(/(?:pukul|jam)\s*(\d{1,2})(?:[.:](\d{2}))?\b/i) || text.match(/\b(\d{1,2}):(\d\d)\b/)
  const day = text.match(/\b(\d{4}-\d\d-\d\d)\b/)
  const relative = /besok|hari ini|lusa|malam ini|sore ini|siang ini/i.test(text)
  let when = 0
  if (clock && (day || relative)) {
    let h = +clock[1],
      mm = Number(clock[2] || 0)
    const period = text.match(/\b(pagi|siang|sore|malam)\b/i)?.[1]
    if (h < 24 && mm < 60 && (period || h > 12 || h === 0 || clock[1].length === 2)) {
      if (period && h < 12 && !/pagi/i.test(period)) h += 12
      const date = day
        ? DateTime.fromISO(day[1], { zone: dt.zoneName })
        : dt.plus({ days: /lusa/i.test(text) ? 2 : /besok/i.test(text) ? 1 : 0 })
      when = date.startOf('day').set({ hour: h, minute: mm }).toMillis() || 0
    }
  }
  return {
    type,
    title: text.slice(0, 350),
    state: /undang|hadir|ikut|datang|ayo|yuk/i.test(text) ? 'Undangan' : 'Usulan',
    when,
    certainty: when ? 'Sedang' : 'Rendah',
    done: false,
    remind: 0,
  }
}

class Journal {
  constructor(knowledge, inbox) {
    this.k = knowledge
    this.inbox = inbox
    this.db = knowledge.db
    this.account = knowledge.account
    this.db.exec(`CREATE TABLE IF NOT EXISTS receipts(
      account TEXT, number TEXT, ref TEXT, id TEXT, at INTEGER, important INTEGER,
      outbound TEXT, stage TEXT, ack INTEGER, parent TEXT, failed INTEGER DEFAULT 0,
      PRIMARY KEY(account,number,ref), UNIQUE(account,id));
      CREATE INDEX IF NOT EXISTS delivery ON receipts(account,outbound);
      CREATE INDEX IF NOT EXISTS period ON receipts(account,at);`)
    this.db
      .prepare("UPDATE receipts SET stage='unknown' WHERE account=? AND stage IN ('sending','created')")
      .run(this.account)
    this.prune()
  }
  prune() {
    const cutoff = Date.now() - 90 * 86400000
    this.db.prepare('DELETE FROM receipts WHERE at<?').run(cutoff)
    this.db.prepare("DELETE FROM workspace WHERE kind='notice' AND updated<?").run(cutoff)
    for (const e of this.k.list('event')) {
      if (!e.auto || !e.number) continue
      const days = this.k.memory.profile(this.account + ':' + e.number).days
      if (e.created < Date.now() - days * 86400000) this.k.remove('event', e.id)
    }
  }
  recent() {
    if (!this.inbox.numbers.length) return []
    const rows = this.db
      .prepare(
        `SELECT r.*,h.body,o.body AS reply FROM receipts r
      JOIN history h ON h.contact=r.account||':'||r.number AND h.ref=r.ref
      LEFT JOIN history o ON o.contact=h.contact AND o.ref='out:'||r.ref
      WHERE r.account=? ORDER BY r.at DESC,r.rowid DESC LIMIT 50`,
      )
      .all(this.account)
    const parents = new Map(rows.map((r) => [r.id, r]))
    return rows
      .filter(
        (r) => this.inbox.hasNumber(r.number) && this.k.memory.profile(this.account + ':' + r.number).memory,
      )
      .map((r) => {
        const outcome = parents.get(r.parent) || r
        return {
          id: r.id,
          number: r.number,
          key: { id: r.ref },
          timestamp: r.at,
          text: r.body,
          important: !!r.important,
          reply: r.reply,
          parent: r.parent,
          delivery: outcome.stage,
          state: outcome.ack ? 'sent' : outcome.stage ? 'unknown' : 'ready',
          reason:
            (r.parent ? 'Digabung · ' : '') +
            (labels[outcome.stage] || (r.failed ? 'Gagal diproses' : 'Riwayat · tidak dikirim ulang')),
        }
      })
  }
  add(m) {
    return this.db
      .prepare('INSERT OR IGNORE INTO receipts(account,number,ref,id,at,important) VALUES(?,?,?,?,?,?)')
      .run(this.account, m.number, m.key.id, m.id, m.timestamp, Number(m.important)).changes
  }
  has(id) {
    return !!this.db.prepare('SELECT 1 FROM receipts WHERE account=? AND outbound=?').get(this.account, id)
  }
  intent(m, parts) {
    this.db
      .prepare("UPDATE receipts SET outbound=?,stage='created' WHERE account=? AND id=?")
      .run(m.sendMessageId, this.account, m.id)
    for (const piece of parts.slice(0, -1)) {
      piece.parent = m.id
      this.db
        .prepare('UPDATE receipts SET parent=? WHERE account=? AND id=?')
        .run(m.id, this.account, piece.id)
    }
  }
  failed(m) {
    this.db.prepare('UPDATE receipts SET failed=1 WHERE account=? AND id=?').run(this.account, m.id)
  }
  receipt(id, stage) {
    if (!id || !labels[stage]) return
    const row = this.db.prepare('SELECT * FROM receipts WHERE account=? AND outbound=?').get(this.account, id)
    if (!row || row.stage === 'rejected' || stages.indexOf(row.stage) >= stages.indexOf(stage)) return
    const ack = row.ack || (stages.indexOf(stage) >= 4 ? Date.now() : null)
    this.db
      .prepare('UPDATE receipts SET stage=?,ack=? WHERE account=? AND id=?')
      .run(stage, ack, this.account, row.id)
    for (const item of this.inbox.messages.filter((m) => m.id === row.id || m.parent === row.id)) {
      item.delivery = stage
      item.state = ack ? 'sent' : stage === 'rejected' ? 'unknown' : stage
      item.reason = (item.parent ? 'Digabung · ' : '') + labels[stage]
    }
  }
  source(id) {
    const row = this.db.prepare('SELECT * FROM receipts WHERE account=? AND id=?').get(this.account, id)
    if (!row || !this.inbox.hasNumber(row.number)) throw Error('Sumber sudah tidak tersedia.')
    const contact = this.account + ':' + row.number
    const body = (ref) =>
      this.db.prepare('SELECT body FROM history WHERE contact=? AND ref=?').get(contact, ref)?.body
    const live = this.inbox.messages.find((m) => m.id === id)
    return {
      number: row.number,
      text: live?.text || body(row.ref) || 'Isi tidak disimpan',
      reply: live?.reply || body('out:' + row.ref),
      timestamp: row.at,
      delivery: live?.delivery || row.stage,
      important: !!row.important,
    }
  }
  suggest(items) {
    const item = items.at(-1)
    const dt = DateTime.fromMillis(item.timestamp, { zone: this.k.settings.zone })
    if (!this.k.memory.profile(item.contact).memory) return
    const single = candidate(item.text, dt)
    const prior = items
      .slice(0, -1)
      .map((i) => this.k.get('event', i.id))
      .filter(Boolean)
    // A second standalone request is a new candidate, even in the same reply window.
    const previous = prior.at(-1)
    let c = single
    if (!previous) c = candidate(items.map((i) => i.text).join(' '), dt)
    else if (!single && previous.auto && /jam|pukul|besok|hari ini|lusa|\d\d[:.]\d\d/i.test(item.text)) {
      c = candidate(previous.title + ' ' + item.text, dt)
      if (c) this.k.remove('event', previous.id)
    }
    if (!c) return
    this.k.put('event', {
      ...c,
      auto: true,
      id: item.id,
      number: item.number,
      source: item.id,
      created: item.timestamp,
    })
  }
  save(data) {
    const existing = data.id && this.k.get('event', data.id)
    const { type, title, state, done } = data
    const parse = (value) => (value ? DateTime.fromISO(value, { zone: this.k.settings.zone }).toMillis() : 0)
    const when = parse(data.time),
      remind = parse(data.alarm)
    if (
      (data.id && !existing) ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 350 ||
      !['Agenda', 'Tugas', 'Tenggat', 'Tindak lanjut'].includes(type) ||
      !['Undangan', 'Usulan', 'Terkonfirmasi'].includes(state) ||
      !Number.isFinite(when) ||
      !Number.isFinite(remind) ||
      typeof done !== 'boolean' ||
      (state === 'Terkonfirmasi' && !when)
    )
      throw Error('Periksa judul, jenis dan waktu. Acara terkonfirmasi harus memiliki waktu.')
    this.k.put('event', {
      created: Date.now(),
      ...existing,
      auto: false,
      title,
      type,
      state,
      when,
      remind,
      done,
      reminded: existing?.remind === remind && existing?.reminded,
      certainty: !when ? 'Rendah' : state === 'Terkonfirmasi' ? 'Tinggi' : 'Sedang',
    })
  }
  events(config) {
    const events = this.k.list('event')
    return events.map((e) => ({
      ...e,
      conflict:
        !!e.when &&
        !e.done &&
        (events.some((x) => x.id !== e.id && !x.done && x.when && Math.abs(x.when - e.when) < 3600000) ||
          localMode('smart', config, this.k.settings, e.when).mode !== 'available'),
    }))
  }
  summary(date, config) {
    const zone = this.k.settings.zone
    const start = (date ? DateTime.fromISO(date, { zone }) : DateTime.now().setZone(zone)).startOf('day')
    if (!start.isValid) throw Error('Tanggal tidak valid')
    const from = +start,
      to = +start.plus({ days: 1 })
    const items = this.db
      .prepare(
        'SELECT id,at,important,ack,failed,stage,number FROM receipts WHERE account=? AND at>=? AND at<? ORDER BY at DESC',
      )
      .all(this.account, from, to)
    const events = this.events(config)
    return {
      from,
      to,
      day: start.toISODate(),
      incoming: items,
      accepted: items.filter((x) => x.ack),
      important: items.filter((x) => x.important),
      problems: items.filter((x) => x.failed || ['rejected', 'unknown'].includes(x.stage)),
      agenda: events.filter(
        (e) => e.type === 'Agenda' && (e.when || e.created) >= from && (e.when || e.created) < to,
      ),
      pending: events.filter((e) => e.type !== 'Agenda' && !e.done && e.created < to),
    }
  }
}
module.exports = { Journal, important, candidate, labels }

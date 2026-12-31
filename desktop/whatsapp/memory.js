const { DatabaseSync } = require('node:sqlite')
const path = require('node:path')

const defaults = {
  memory: false, days: 7, tone: 'santai', nickname: '', emoji: 'sesekali',
  length: 'singkat', preferences: '', facts: '', model: 'qwen2.5:1.5b',
  vision: 'moondream:latest', schedule: false, start: '22:00', end: '06:00',
  seconds: 2, notify: true
}
const choices = {
  days: [1, 7, 30, 90], seconds: [2, 5, 10, 30], tone: ['santai', 'formal', 'hangat'],
  emoji: ['tanpa emoji', 'sesekali', 'sering'], length: ['singkat', 'sedang', 'panjang']
}

function validate(input) {
  const result = {}
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = input[key]
    if (typeof value !== typeof fallback || (choices[key] && !choices[key].includes(value)) ||
        (typeof value === 'string' && value.length > (key === 'nickname' ? 40 : 240))) {
      throw new Error('Pengaturan tidak valid untuk ' + key)
    }
    result[key] = value
  }
  for (const name of [result.model, result.vision]) {
    if (!/^[a-z0-9][\w./:-]{0,100}$/i.test(name) || /cloud/i.test(name)) throw new Error('Gunakan model lokal.')
  }
  for (const time of [result.start, result.end]) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Jam tidak valid.')
  }
  if (result.start === result.end) throw new Error('Jam tidur dan bangun harus berbeda.')
  return result
}

class Memory {
  constructor(dir) {
    this.db = new DatabaseSync(path.join(dir, 'mytwin.sqlite'))
    this.db.exec(`
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS profiles(
        contact TEXT PRIMARY KEY, settings TEXT NOT NULL, summary TEXT DEFAULT '', oldest INTEGER);
      CREATE TABLE IF NOT EXISTS history(
        id INTEGER PRIMARY KEY, contact TEXT NOT NULL, ref TEXT NOT NULL, at INTEGER NOT NULL,
        role TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(contact,ref));
      CREATE INDEX IF NOT EXISTS by_contact ON history(contact,at);
    `)
    this.prune()
  }

  profile(contact) {
    const row = this.db.prepare('SELECT settings FROM profiles WHERE contact=?').get(contact)
    return row ? validate({ ...defaults, ...JSON.parse(row.settings) }) : { ...defaults }
  }

  save(contact, settings) {
    const config = validate(settings)
    if (!contact && config.memory) throw new Error('Tentukan nomor WhatsApp terlebih dahulu.')
    this.db.prepare(`INSERT INTO profiles(contact,settings) VALUES(?,?)
      ON CONFLICT(contact) DO UPDATE SET settings=excluded.settings`).run(contact, JSON.stringify(config))
    this.prune()
    return config
  }

  prune() {
    for (const { contact, settings } of this.db.prepare('SELECT contact,settings FROM profiles').all()) {
      const cutoff = Date.now() - JSON.parse(settings).days * 86400000
      this.db.prepare('DELETE FROM history WHERE contact=? AND at<?').run(contact, cutoff)
      this.db.prepare("UPDATE profiles SET summary='',oldest=NULL WHERE contact=? AND oldest<?").run(contact, cutoff)
    }
  }

  clear(contact) {
    if (contact === null) {
      this.db.exec("DELETE FROM history; UPDATE profiles SET summary='', oldest=NULL")
    } else {
      this.db.prepare('DELETE FROM history WHERE contact=?').run(contact)
      this.db.prepare("UPDATE profiles SET summary='', oldest=NULL WHERE contact=?").run(contact)
    }
  }

  add(contact, ref, role, body) {
    if (!contact || !this.profile(contact).memory) return
    this.db.prepare('INSERT OR IGNORE INTO history(contact,ref,at,role,body) VALUES(?,?,?,?,?)')
      .run(contact, ref, Date.now(), role, body.slice(0, 4000))
  }

  rows(contact, limit = 100, before = Number.MAX_SAFE_INTEGER) {
    return this.db.prepare(`SELECT id,ref,at,role,body FROM history
      WHERE contact=? AND id<? ORDER BY id DESC LIMIT ?`).all(contact, before, limit).reverse()
  }

  summary(contact) {
    return this.db.prepare('SELECT summary FROM profiles WHERE contact=?').get(contact)?.summary || ''
  }

  context(contact, ref) {
    this.prune()
    if (!this.profile(contact).memory) return ''
    const current = this.db.prepare('SELECT id FROM history WHERE contact=? AND ref=?').get(contact, ref)
    if (!current) return ''
    const previous = this.rows(contact, 6, current.id).map(r => r.role + ': ' + r.body.slice(0, 160))
    return [this.summary(contact), ...previous].filter(Boolean).join('\n')
  }

  setSummary(contact, text, oldest) {
    this.db.prepare('UPDATE profiles SET summary=?,oldest=? WHERE contact=?').run(text, oldest, contact)
  }

  stats(contact) {
    return this.db.prepare(`SELECT date(at/1000,'unixepoch','localtime') AS day, role, count(*) AS count
      FROM history WHERE contact=? GROUP BY day,role ORDER BY day DESC`).all(contact)
  }
}
module.exports = { Memory, defaults, validate }

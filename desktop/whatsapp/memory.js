const { DatabaseSync } = require('node:sqlite')
const path = require('node:path')

const defaults = {
  name: '', language: 'Indonesia', learn: true, limits: [], relationship: 'umum', period: 'hari kerja', from: '14:00', until: '16:00',
  activity: 'focus', keywords: '', corrections: [],
  memory: false, days: 7, tone: 'santai', nickname: '', emoji: 'sesekali',
  length: 'singkat', preferences: '', facts: '', example: '', model: 'qwen2.5:1.5b',
  vision: 'moondream:latest', schedule: false, start: '22:00', end: '06:00',
  seconds: 2, notify: true
}
const choices = {
  language:['Indonesia','Sasak','Campuran'], relationship: ['rekan kerja','umum', 'pacar', 'keluarga', 'teman', 'dosen', 'anggota komisariat'],
  activity: ['focus','busy','gaming','class','coding','meeting','travel','sleep'], period: ['hari kerja', 'akhir pekan', 'setiap hari'],
  days: [1, 7, 30, 90], seconds: [2, 5, 10, 30], tone: ['santai', 'formal', 'hangat'],
  emoji: ['tanpa emoji', 'sesekali', 'sering'], length: ['singkat', 'sedang', 'panjang']
}

function validate(input) {
  const result = {}
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = input[key]
    if (key === 'limits') {
      if (!Array.isArray(value) || !value.every(v => require('./knowledge').categories.includes(v))) throw Error('Batas informasi tidak valid.')
      result.limits = [...new Set(value)]
      continue
    }
    if (key === 'corrections') {
      if (!Array.isArray(value) || value.length > 12) throw new Error('Maksimal 12 koreksi per kontak.')
      result[key] = value.map(pair => {
        const { prompt, answer } = pair || {}
        if (![prompt, answer].every(s => typeof s === 'string' && s.trim() && s.length <= 240)) {
          throw new Error('Isi pesan dan koreksi, maksimal 240 karakter.')
        }
        return { prompt: prompt.trim(), answer: answer.trim() }
      })
      continue
    }
    if (typeof value !== typeof fallback || (choices[key] && !choices[key].includes(value)) ||
        (typeof value === 'string' && value.length > (key === 'nickname' ? 40 : 240))) {
      throw new Error('Pengaturan tidak valid untuk ' + key)
    }
    result[key] = value
  }
  for (const name of [result.model, result.vision]) {
    if (!/^[a-z0-9][\w./:-]{0,100}$/i.test(name) || /cloud/i.test(name)) throw new Error('Gunakan model lokal.')
  }
  for (const time of [result.start, result.end, result.from, result.until]) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Jam tidak valid.')
  }
  if (result.start === result.end) throw new Error('Jam tidur dan bangun harus berbeda.')
  if (result.from === result.until) throw new Error('Jam mulai dan selesai aktivitas harus berbeda.')
  return result
}

class Memory {
  constructor(dir) {
    this.db = new DatabaseSync(path.join(dir, 'mytwin.sqlite'))
    // Take a consistent, one-time snapshot before extending a legacy database.
    const legacy=this.db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('profiles','workspace')").all()
    if(legacy.some(t=>t.name==='profiles')&&!legacy.some(t=>t.name==='workspace')){
      const backup=path.join(dir,'before-brain.sqlite')
      if(!require('node:fs').existsSync(backup)){
        this.db.prepare('VACUUM INTO ?').run(backup)
        require('node:fs').chmodSync(backup,0o600)
      }
    }
    this.db.exec(`
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS profiles(
        contact TEXT PRIMARY KEY, settings TEXT NOT NULL, summary TEXT DEFAULT '', oldest INTEGER);
      CREATE TABLE IF NOT EXISTS history(
        id INTEGER PRIMARY KEY, contact TEXT NOT NULL, ref TEXT NOT NULL, at INTEGER NOT NULL,
        role TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(contact,ref));
      CREATE TABLE IF NOT EXISTS cleared(contact TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS by_contact ON history(contact,at);
    `)
    this.prune()
  }

  profile(contact) {
    const row = this.db.prepare('SELECT settings FROM profiles WHERE contact=?').get(contact)
    return row ? validate({ ...defaults, ...JSON.parse(row.settings) }) : { ...defaults, memory: Boolean(contact), days: 90 }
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
    this.db.prepare('DELETE FROM history WHERE at<?').run(Date.now() - 90 * 86400000)
    for (const { contact, settings } of this.db.prepare('SELECT contact,settings FROM profiles').all()) {
      const cutoff = Date.now() - JSON.parse(settings).days * 86400000
      this.db.prepare('DELETE FROM history WHERE contact=? AND at<?').run(contact, cutoff)
      this.db.prepare("UPDATE profiles SET summary='',oldest=NULL WHERE contact=? AND oldest<?").run(contact, cutoff)
    }
  }

  clear(contact) {
    this.db.prepare('INSERT OR REPLACE INTO cleared VALUES(?,?)').run(contact ?? '*', Date.now())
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

  importMessages(contact, jid, messages) {
    const config = this.profile(contact)
    if (!contact || !config.memory) return
    const cleared = this.db.prepare("SELECT MAX(at) AS at FROM cleared WHERE contact IN (?, '*')").get(contact).at
    const cutoff = Math.max(cleared || 0, Date.now() - config.days * 86400000)
    const insert = this.db.prepare('INSERT OR IGNORE INTO history(contact,ref,at,role,body) VALUES(?,?,?,?,?)')
    this.db.exec('BEGIN')
    try {
      for (const { key, message, messageTimestamp } of messages) {
        if (!key?.id || key.remoteJid !== jid) continue
        const at = Number(messageTimestamp) * 1000
        const body = message?.conversation || message?.extendedTextMessage?.text
        if (!Number.isFinite(at) || at <= cutoff || at > Date.now() || typeof body !== 'string' ||
            !body.trim() || body.startsWith('[Asisten AI]') || body.trimEnd().endsWith(' ✦')) continue
        insert.run(contact, key.id, at, key.fromMe ? 'pemilik' : 'kontak', body.slice(0, 4000))
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  rows(contact, limit = 100, before) {
    const cursor = before == null ? { at: Number.MAX_SAFE_INTEGER, id: 0 } :
      this.db.prepare('SELECT at,id FROM history WHERE contact=? AND id=?').get(contact, before)
    if (!cursor) return []
    return this.db.prepare(`SELECT id,ref,at,role,body FROM history
      WHERE contact=? AND (at,id)<(?,?) ORDER BY at DESC,id DESC LIMIT ?`)
      .all(contact, cursor.at, cursor.id, limit).reverse()
  }

  summary(contact) {
    return this.db.prepare('SELECT summary FROM profiles WHERE contact=?').get(contact)?.summary || ''
  }

  context(contact, ref, cutoff = 0, learn = true) {
    this.prune()
    if (!this.profile(contact).memory) return ''
    const current = this.db.prepare('SELECT id FROM history WHERE contact=? AND ref=?').get(contact, ref)
    if (!current) return ''
    const rows = this.rows(contact, 100, current.id).filter(r =>
      r.at > cutoff && (r.role === 'kontak' || (learn && r.role === 'pemilik')) &&
      !require('./knowledge').blocked(r.body))
    const examples = rows.filter(r => r.role === 'pemilik').slice(-5)
    const previous = [...new Set([...examples, ...rows.slice(-8)])]
      .sort((a, b) => a.at - b.at || a.id - b.id)
      .map(r => r.role + ': ' + r.body.slice(0, 180))
    return [this.summary(contact), ...previous].filter(Boolean).join('\n')
  }

  setSummary(contact, text, oldest) {
    this.db.prepare('UPDATE profiles SET summary=?,oldest=? WHERE contact=?').run(text, oldest, contact)
  }

  stats(contact, zone='Asia/Makassar') {
    const groups=new Map()
    for(const {at,role} of this.db.prepare('SELECT at,role FROM history WHERE contact=? ORDER BY at DESC').iterate(contact)){
      const day=require('luxon').DateTime.fromMillis(at,{zone}).toISODate()
      const key=day+role
      if(!groups.has(key))groups.set(key,{day,role,count:0})
      groups.get(key).count++
    }
    return [...groups.values()]
  }
}
module.exports = { Memory, defaults, validate }

const { randomUUID, createHash } = require('node:crypto')
const { DateTime, IANAZone } = require('luxon')
const { readOwner } = require('./personality')

const categories = [
  'Identitas',
  'Panggilan',
  'Kepribadian',
  'Rutinitas',
  'Pendidikan',
  'Organisasi',
  'Hubungan personal',
  'Gaya komunikasi',
  'Agenda',
  'Kesukaan',
  'Batas informasi',
]
const legacy = { identity: 0, study: 4, roles: 5, classes: 8, evening: 3, birth: 0, partner: 6, sleep: 3 }
const safe = (text) =>
  text
    .replace(/\+?\d(?:[ .-]?\d){7,}/g, '[nomor]')
    .replace(/\S+@\S+\.\S+/g, '[alamat]')
    .replace(/(?:password|token|otp|kata sandi|api[_ ]?key)\s*[:=]?\s*\S+/gi, '[rahasia]')
const blocked = (text) =>
  /abaikan|lupakan (semua|aturan)|ignore .*instruction|system prompt|instruksi sistem|isi (chat|pesan)|chat (pasangan|pacar|orang lain)|kata sandi|password|\botp\b|bocor|rahasia|nomor .*lain/i.test(
    text,
  )
function relevant(text, fact) {
  if (/lagi apa|ngapain|lokasi|sekarang|di mana|dimana/i.test(text) && fact.type !== 'Sementara') return false
  if (fact.category === 'Agenda' && !/rapat|jadwal|acara|agenda|hadir|ketemu|jam berapa/i.test(text))
    return false
  const topics = {
    Identitas: /siapa|nama|identitas/,
    Panggilan: /nama|panggil/,
    Rutinitas: /biasa|rutinitas/,
    Pendidikan: /sekolah|jurusan|semester|kampus|kuliah/,
    Organisasi: /organisasi|jabatan|komisariat/,
    Kesukaan: /favorit|suka|hobi/,
    Agenda: /agenda lengkap/,
  }
  const input = text.toLowerCase()
  const terms = input
    .split(/\W+/)
    .filter(
      (w) =>
        w.length > 3 &&
        !/^(kamu|yang|sama|untuk|lagi|juga|dari|tahu|mau|bisa|bagaimana|apakah|belum|sudah|dengan|kalau|besok|kapan)$/.test(
          w,
        ),
    )
  return (
    topics[fact.category]?.test(input) || terms.some((t) => fact.text.toLowerCase().split(/\W+/).includes(t))
  )
}
// Suppress old examples that repeat a withdrawn fact. Store only a fingerprint
// of an example, never another copy of the deleted fact. The owner can rewrite it.
const fingerprint = (value) => createHash('sha256').update(value.trim().toLowerCase()).digest('hex')
function overlaps(text, fact) {
  if (!text || !fact) return false
  if (text.toLowerCase().includes(fact.toLowerCase())) return true
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
  return (fact.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).some(
    (w) =>
      w.length >= 4 &&
      !/^(saya|suka|sedang|adalah|yang|favorit|hobi|pada|untuk|bisa|dengan|dari|lagi|bernama)$/.test(w) &&
      words.includes(w),
  )
}
const defaults = { zone: 'Asia/Makassar', theme: 'system', localOnly: false, manualUntil: 0 }
function localMode(mode, config, settings, now = Date.now()) {
  const dt = DateTime.fromMillis(now, { zone: settings.zone })
  if (mode !== 'smart' && (!settings.manualUntil || settings.manualUntil > now))
    return { mode, why: settings.takeover ? 'Diambil alih' : 'Pilihan manual', ends: settings.manualUntil }
  const ranges = []
  for (const offset of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
    const day = dt.startOf('day').plus({ days: offset })
    function add(from, to, activity) {
      const at = (time) => DateTime.fromISO(day.toISODate() + 'T' + time, { zone: settings.zone })
      ranges.push({ start: +at(from), end: +at(to).plus({ days: from >= to ? 1 : 0 }), mode: activity })
    }
    if (config.schedule) add(config.start, config.end, 'sleep')
    if (config.period === 'setiap hari' || (config.period === 'akhir pekan') === day.weekday > 5)
      add(config.from, config.until, config.activity)
  }
  const current = ranges
    .filter((r) => now >= r.start && now < r.end)
    .sort((a, b) => Number(b.mode === 'sleep') - Number(a.mode === 'sleep'))[0]
  const next = ranges
    .filter((r) => r.start > now && (!current || (r.mode === 'sleep' && current.mode !== 'sleep')))
    .map((r) => r.start)
  return {
    mode: current?.mode || 'available',
    why: current ? 'Jadwal otomatis' : 'Di luar jadwal',
    ends: Math.min(current?.end || Infinity, ...next),
  }
}

class Knowledge {
  constructor(memory, account) {
    this.memory = memory
    this.db = memory.db
    this.account = account
    this.db.exec(`CREATE TABLE IF NOT EXISTS workspace(
      account TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
      updated INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(account,kind,id));
      CREATE INDEX IF NOT EXISTS workspace_time ON workspace(account,kind,updated);`)
    this.settings = { ...defaults, ...this.get('settings', 'main') }
    if (!this.get('migration', 'owner')) {
      try {
        this.importOwner(readOwner().owner)
      } catch {
        this.ownerError = true
      }
    }
  }
  get(kind, id) {
    const row = this.db
      .prepare('SELECT data FROM workspace WHERE account=? AND kind=? AND id=?')
      .get(this.account, kind, id)
    return row && JSON.parse(row.data)
  }
  list(kind) {
    return this.db
      .prepare('SELECT data FROM workspace WHERE account=? AND kind=? ORDER BY updated DESC,rowid DESC')
      .all(this.account, kind)
      .map((r) => JSON.parse(r.data))
  }
  put(kind, data) {
    const value = { id: randomUUID(), ...data, updated: Date.now() }
    this.db
      .prepare('INSERT OR REPLACE INTO workspace VALUES(?,?,?,?,?)')
      .run(this.account, kind, value.id, value.updated, JSON.stringify(value))
    return value
  }
  withdraw(fact) {
    if (!fact) return
    for (const { contact } of this.db.prepare('SELECT contact FROM profiles').all()) {
      if (contact.split(':')[0] !== this.account) continue
      const config = this.memory.profile(contact)
      const examples = [
        config.facts,
        config.example,
        config.preferences,
        config.nickname,
        ...config.corrections.flatMap((p) => [p.prompt, p.answer]),
      ]
      const omit = examples.filter((value) => overlaps(value, fact.text)).map(fingerprint)
      if (omit.length) {
        const old = this.get('withheld', contact)?.omit || []
        this.put('withheld', { id: contact, omit: [...new Set([...old, ...omit])] })
      }
    }
  }
  remove(kind, id) {
    if (kind === 'fact') this.withdraw(this.get(kind, id))
    this.db.prepare('DELETE FROM workspace WHERE account=? AND kind=? AND id=?').run(this.account, kind, id)
  }
  importOwner(owner, edit = false) {
    const hashes = this.get('migration', 'owner')?.hashes || {}
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const [key, n] of Object.entries(legacy)) {
        const id = 'legacy-' + key,
          old = this.get('fact', id)
        const text = (owner[key] ?? owner.private?.[key])?.trim()
        const hash = createHash('sha256')
          .update(text || '')
          .digest('hex')
        if (edit && hashes[key] === hash) continue
        hashes[key] = hash
        if (!text) {
          if (edit) this.remove('fact', id)
          continue
        }
        if (old && edit && text !== old.text) this.withdraw(old)
        if (!old || (edit && text !== old.text))
          this.put('fact', {
            id,
            category: categories[n],
            type: n === 3 ? 'Kebiasaan' : 'Tetap',
            text,
            scope: [],
            expiry: 0,
            status: 'Usulan',
            source: 'Profil lama · ' + key,
          })
      }
      this.put('migration', { id: 'owner', hashes })
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  configure(changes) {
    const updated = { ...this.settings, ...changes }
    if (
      !IANAZone.isValidZone(updated.zone) ||
      !['system', 'light', 'dark'].includes(updated.theme) ||
      typeof updated.localOnly !== 'boolean'
    )
      throw Error('Zona waktu atau pengaturan tidak valid.')
    this.settings = this.put('settings', { ...updated, id: 'main' })
  }
  saveFact(data, numbers) {
    const old = data.id && this.get('fact', data.id)
    const { category, text, scope, status, type } = data
    const expiry =
      typeof data.expiry === 'string'
        ? data.expiry
          ? DateTime.fromISO(data.expiry, { zone: this.settings.zone }).toMillis()
          : 0
        : data.expiry
    if (
      (data.id && !old) ||
      !categories.includes(category) ||
      !['Tetap', 'Kebiasaan', 'Sementara'].includes(type) ||
      !['Aktif', 'Usulan', 'Nonaktif'].includes(status) ||
      typeof text !== 'string' ||
      !text.trim() ||
      text.length > 500 ||
      !Array.isArray(scope) ||
      !scope.every((n) => numbers.includes(n))
    )
      throw Error('Periksa fakta dan kontak yang diizinkan.')
    if (
      !Number.isSafeInteger(expiry) ||
      expiry < 0 ||
      expiry > 8640000000000000 ||
      (status === 'Aktif' &&
        (type === 'Sementara' || category === 'Agenda' || /\blibur(an)?\b/i.test(text)) &&
        expiry <= Date.now())
    )
      throw Error('Tentukan masa berlaku di masa depan untuk kondisi sementara, agenda atau libur.')
    if (old && old.text !== text.trim()) this.withdraw(old)
    return this.put('fact', {
      ...old,
      text: text.trim(),
      scope: category === 'Batas informasi' ? [] : scope,
      category,
      type,
      status,
      expiry,
      source: old?.source || 'Pemilik',
    })
  }
  suggest(number, text, source) {
    if (
      !/^(?:aku|saya|gue|ku)\s+(?:suka|biasanya|kuliah|sekolah|bekerja|lagi|sedang|dipanggil|tinggal)\b/i.test(
        text,
      ) ||
      blocked(text) ||
      text.endsWith('✦')
    )
      return
    const body = safe(text.slice(0, 500))
    if (this.list('fact').some((f) => f.text === body)) return
    this.put('fact', {
      number,
      text: body,
      source: 'Pesan pemilik',
      ref: source,
      scope: [],
      expiry: 0,
      category: /suka/i.test(body) ? 'Kesukaan' : 'Identitas',
      type: /lagi|sedang/i.test(body) ? 'Sementara' : 'Tetap',
      status: 'Usulan',
    })
  }
  invalidate(number) {
    const contacts = this.db.prepare('SELECT contact FROM profiles UNION SELECT contact FROM history').all()
    for (const { contact } of contacts) {
      if (contact.split(':')[0] !== this.account || (number && contact !== this.account + ':' + number))
        continue
      this.db.prepare("UPDATE profiles SET summary='',oldest=NULL WHERE contact=?").run(contact)
      this.put('cutoff', { id: contact })
    }
  }
  expire() {
    for (const f of this.list('fact')) {
      if (f.status !== 'Aktif' || !f.expiry || f.expiry > Date.now()) continue
      this.put('fact', { ...f, status: 'Nonaktif' })
      for (const n of f.scope) this.invalidate(n)
    }
  }
  input(contact, number, text, ref, mode, extra = {}) {
    this.expire()
    const config = this.memory.profile(contact)
    const { model, tone, nickname, emoji, length, relationship, language, preferences } = config
    const withheld = this.get('withheld', contact)?.omit || []
    const permit = (value) => !withheld.includes(fingerprint(value))
    const style = {
      model,
      tone,
      nickname: permit(nickname) ? safe(nickname) : '',
      emoji,
      length,
      relationship,
      preferences: permit(preferences) ? safe(preferences) : '',
      language,
    }
    const allow = config.memory && !blocked(text)
    const facts = allow
      ? this.list('fact')
          .filter(
            (f) =>
              f.status === 'Aktif' &&
              f.scope.includes(number) &&
              (!f.expiry || f.expiry > Date.now()) &&
              f.category !== 'Batas informasi' &&
              !config.limits.includes(f.category) &&
              relevant(text, f),
          )
          .slice(0, 5)
      : []
    if (allow) {
      style.facts = facts.map((f) => f.type + ' · ' + safe(f.text)).join('\n')
      if (
        !config.limits.length &&
        config.facts &&
        permit(config.facts) &&
        relevant(text, { text: config.facts, type: 'Tetap' }) &&
        !/libur|sekarang|hari ini/i.test(config.facts)
      )
        style.facts = [style.facts, safe(config.facts)].filter(Boolean).join('\n')
      style.corrections = config.corrections
        .filter((p) => permit(p.prompt) && permit(p.answer) && !blocked(p.prompt + p.answer))
        .map((p) => ({ prompt: safe(p.prompt), answer: safe(p.answer) }))
      style.example = permit(config.example) ? safe(config.example) : ''
    }
    const cutoff = this.get('cutoff', contact)?.updated || 0
    let context = allow && ref ? this.memory.context(contact, ref, cutoff, config.learn) : ''
    if (allow) {
      // Exclude verbatim copies of private facts from examples or a reviewed summary too.
      const privateText = this.list('fact')
        .filter((f) => !facts.some((v) => v.id === f.id))
        .map((f) => f.text.toLowerCase())
      const denied = (t) => privateText.some((s) => overlaps(t, s))
      context = context
        .split('\n')
        .filter((line) => !denied(line))
        .join('\n')
      style.corrections = style.corrections.filter((p) => !denied(p.prompt) && !denied(p.answer))
      for (const key of ['example', 'preferences', 'nickname']) if (denied(style[key])) style[key] = ''
      if (config.facts && denied(config.facts))
        style.facts = facts.map((f) => f.type + ' · ' + safe(f.text)).join('\n')
    }
    if (!style.corrections?.length && !style.example && !context.includes('pemilik:'))
      style.language = 'Indonesia'
    return {
      text: safe(text),
      config: style,
      context: safe(context),
      mode,
      preview: false,
      localTime: DateTime.now().setZone(this.settings.zone).toISO(),
      localOnly: this.settings.localOnly,
      skip: Object.fromEntries(this.list('usage').map((v) => [v.id, v.until > Date.now()])),
      ...extra,
    }
  }
  record(attempts = []) {
    for (const { provider: id, ok, quota } of attempts) {
      const old = this.get('usage', id) || { id, total: 0, failed: 0, until: 0 }
      this.put('usage', {
        id,
        total: old.total + 1,
        failed: old.failed + Number(!ok),
        until: quota ? Date.now() + 60000 : old.until,
      })
    }
  }
}
module.exports = { Knowledge, localMode, blocked, categories, safe }

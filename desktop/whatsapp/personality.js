const fs = require('node:fs')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')

function ownerFile() {
  return process.env.MYTWIN_OWNER_FILE || path.resolve(__dirname, '../../owner.local.json')
}
const fields = ['identity', 'study', 'roles', 'classes', 'evening', 'birth', 'partner', 'sleep']

function readOwner(file = ownerFile()) {
  const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '{}'
  const owner = JSON.parse(raw)
  const revision = createHash('sha256').update(raw).digest('hex')
  return { owner, revision }
}

function saveOwner(data, file = ownerFile()) {
  const { owner, revision } = readOwner(file)
  if (revision !== data.revision) throw new Error('Profil berubah. Buka ulang Kepribadian.')
  owner.private ??= {}
  for (const key of fields) {
    const privateField = ['birth', 'partner', 'sleep'].includes(key)
    const value = (privateField ? data.owner?.private : data.owner)?.[key]
    if (typeof value !== 'string' || value.length > 500) throw new Error('Isi profil tidak valid.')
    const target = privateField ? owner.private : owner
    target[key] = value.trim()
  }
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(owner, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, file)
  } finally { fs.rmSync(tmp, { force: true }) }
}

function activity(config, date = new Date()) {
  const time = date.toTimeString().slice(0, 5)
  const overnight = config.from > config.until
  const day = (date.getDay() + (overnight && time < config.until ? 6 : 0)) % 7
  const inside = overnight ? time >= config.from || time < config.until :
    time >= config.from && time < config.until
  const matches = config.period === 'setiap hari' ||
    (config.period === 'akhir pekan') === (day === 0 || day === 6)
  return inside && matches ? config.activity : 'available'
}

module.exports = { readOwner, saveOwner, activity }

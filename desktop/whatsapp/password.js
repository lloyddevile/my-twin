const fs = require('node:fs')
const path = require('node:path')
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto')
const derive = require('node:util').promisify(scrypt)

function passwordStore(dir) {
  const file = path.join(dir, 'password.json')
  let record = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  if (record !== null && (!/^[a-f0-9]{32}$/.test(record.salt) || !/^[a-f0-9]{64}$/.test(record.hash))) {
    throw Error('Berkas password tidak valid.')
  }
  const hash = (password, salt) => derive(password, salt, 32, {
    N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024
  })
  let busy = false
  async function authenticate(password, next, setup = false) {
    if (busy) throw Error('Pemeriksaan sedang berjalan. Coba lagi sebentar.')
    if (setup !== !record || typeof password !== 'string' || password.length > 256) return false
    busy = true
    try {
      if (record && !timingSafeEqual(await hash(password, record.salt), Buffer.from(record.hash, 'hex'))) return false
      if (setup || next !== undefined) {
        const value = setup ? password : next
        if (typeof value !== 'string' || value.trim().length < 12 || value.length > 256) {
          throw Error('Gunakan password 12–256 karakter.')
        }
        const salt = randomBytes(16).toString('hex')
        const updated = {salt, hash:(await hash(value, salt)).toString('hex')}
        const tmp = file + '.' + salt
        fs.writeFileSync(tmp, JSON.stringify(updated), {mode:0o600, flag:'wx'})
        try {
          if (setup) fs.linkSync(tmp, file)
          else fs.renameSync(tmp, file)
          record = updated
        } finally { fs.rmSync(tmp, {force:true}) }
      }
      return true
    } finally { busy = false }
  }
  return { configured: () => !!record, authenticate }
}

module.exports = {passwordStore}

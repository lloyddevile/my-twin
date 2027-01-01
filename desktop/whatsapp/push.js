const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const webpush = require('web-push')
const deviceId = (endpoint) => createHash('sha256').update(endpoint).digest('hex')
const notificationTag = (id) => deviceId(id).slice(0, 24)
function createPush(db, dir, transport = webpush.sendNotification) {
  const file = path.join(dir, 'push-vapid.json')
  if (!fs.existsSync(file))
    fs.writeFileSync(file, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600, flag: 'wx' })
  const keys = JSON.parse(fs.readFileSync(file, 'utf8'))
  db.exec('CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,subscription TEXT NOT NULL)')
  const remove = (id) => db.prepare('DELETE FROM devices WHERE id=?').run(id)
  return {
    handle({ op, subscription, endpoint }) {
      if (op === 'status')
        return {
          key: keys.publicKey,
          enabled: !!endpoint && !!db.prepare('SELECT 1 FROM devices WHERE id=?').get(deviceId(endpoint)),
        }
      if (op === 'remove') {
        remove(deviceId(endpoint))
        return true
      }
      if (op !== 'subscribe') throw Error('Perintah push tidak valid.')
      const url = new URL(subscription.endpoint)
      if (
        url.protocol !== 'https:' ||
        url.port ||
        url.username ||
        url.password ||
        url.href.length > 4096 ||
        !/^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*notify\.windows\.com|(?:[\w-]+\.)*push\.apple\.com)$/.test(
          url.hostname,
        )
      )
        throw Error('Layanan push perangkat belum didukung.')
      const { auth, p256dh } = subscription.keys
      if (!/^[\w-]{22}={0,2}$/.test(auth) || !/^[\w-]{87}=?$/.test(p256dh))
        throw Error('Langganan tidak valid.')
      db.prepare('INSERT OR REPLACE INTO devices VALUES(?,?)').run(
        deviceId(subscription.endpoint),
        JSON.stringify(subscription),
      )
      return true
    },
    async send(id) {
      const devices = db.prepare('SELECT * FROM devices').all()
      if (!devices.length) return 'Tidak ada perangkat'
      const tag = notificationTag(id)
      const results = await Promise.allSettled(
        devices.map(async (device) => {
          try {
            await transport(JSON.parse(device.subscription), JSON.stringify({ tag }), {
              TTL: 1800,
              timeout: 8000,
              topic: tag,
              vapidDetails: {
                ...keys,
                subject: process.env.MYTWIN_PUSH_CONTACT || 'mailto:admin@example.org',
              },
            })
          } catch (e) {
            if ([404, 410].includes(e.statusCode)) remove(device.id)
            throw Error('Push gagal')
          }
        }),
      )
      const ok = results.filter((r) => r.status === 'fulfilled').length
      return ok
        ? `Layanan push menerima ${ok}/${devices.length} · tampilan di perangkat belum diketahui`
        : 'Pengiriman push gagal'
    },
  }
}
module.exports = { createPush, notificationTag }

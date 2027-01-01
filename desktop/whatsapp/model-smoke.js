// Opt-in regression check. Uses the real local model with an isolated, unlinked account.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { WhatsApp } = require('./server')

async function smoke() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytwin-local-'))
  process.env.MYTWIN_WORKER = path.resolve(__dirname, '../../target/release/mytwin')
  process.env.MYTWIN_OWNER_FILE = path.join(dir, 'owner.local.json')
  process.env.MYTWIN_PROVIDER_FILE = path.join(dir, 'providers.env')
  for (const key of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OLLAMA_BASE_URL']) delete process.env[key]
  const app = new WhatsApp(dir, {}, null)
  const x = app.assistant
  const number = '628000000001'
  const call = (op, data = {}) => x.handle({ op, data: { number, version: x.version, ...data } })
  try {
    app.addContact(number)
    call('settings', { zone: 'Asia/Makassar', theme: 'system', localOnly: true })
    call('fact', {
      fact: {
        category: 'Kesukaan',
        type: 'Tetap',
        expiry: 0,
        status: 'Aktif',
        scope: [number],
        text: 'Hobi favoritnya menggambar.',
      },
    })
    const cases = [
      ['teman', 'Kom\nbesok\nrapatnya jam berapa?', /belum|tidak tahu|nggak tahu/i],
      ['dosen', 'Apakah bisa hadir besok?', /belum|tidak bisa memastikan/i],
      ['teman', 'Hobi favoritnya apa?', /gambar/i],
      ['teman', 'capek banget, tugas belum kelar malah nambah', /tugas|tambah|capek|lelah|beres|berat/i],
    ]
    for (const [relationship, text, expected] of cases) {
      call('save', { config: { ...x.config, relationship } })
      const job = call('simulate', { text })
      while (!call('job', { job }).done) await wait(200)
      const result = call('job', { job })
      assert.match(result.via || '', /^Ollama/, 'Periksa layanan Ollama dan qwen2.5:1.5b')
      assert.match(result.result, expected)
      assert.doesNotMatch(result.result, /beliau|pemilik akun|minta bantuan|hematnya|[0-9]|\[Asisten AI\]/i)
      assert.equal(result.result.match(/✦/g)?.length, 1)
      console.log(relationship, result.via, 'OK')
    }
    const usage = call('providers').usage
    assert.deepEqual(
      usage.map(({ id, total, failed }) => [id, total, failed]),
      [['Ollama', 4, 0]],
    )
    assert.equal(app.connection, 'idle')
    assert.equal(x.armed, false)
  } finally {
    app.stop()
    x.memory.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

smoke().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

const fs = require('node:fs')
const path = require('node:path')
const keys = { Gemini: 'GEMINI_API_KEY', Groq: 'GROQ_API_KEY' }
function configFile(app) {
  return (
    process.env.MYTWIN_PROVIDER_FILE ||
    path.join(process.env.MYTWIN_DATA || path.dirname(app.authDir), 'providers.env')
  )
}
function providerSettings(app, change) {
  const file = configFile(app)
  let content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (change) {
    const { provider, value } = change
    if (
      !Object.hasOwn(keys, provider) ||
      typeof value !== 'string' ||
      (value && !/^[\w.-]{8,500}$/.test(value))
    )
      throw Error('Periksa kunci API.')
    const name = keys[provider]
    if (process.env[name]) throw Error('Kunci ini dikelola melalui variabel lingkungan.')
    content =
      content
        .split(/\r?\n/)
        .filter((l) => l.split('=')[0].trim().toUpperCase() !== name)
        .join('\n')
        .trim() +
      '\n' +
      name +
      '=' +
      value +
      '\n'
    fs.writeFileSync(file + '.tmp', content, { mode: 0o600, flag: 'wx' })
    fs.renameSync(file + '.tmp', file)
  }
  return Object.entries(keys).map(([provider, key]) => ({
    provider,
    configured:
      !!process.env[key] ||
      content.split(/\r?\n/).some((line) => {
        const [name, ...parts] = line.split('=')
        return (
          name.trim().toUpperCase() === key &&
          !!parts
            .join('=')
            .trim()
            .replace(/^["']|["']$/g, '')
        )
      }),
  }))
}
module.exports = { providerSettings, configFile }

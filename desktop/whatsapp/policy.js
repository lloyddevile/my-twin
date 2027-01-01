const { blocked, safe } = require('./knowledge')
const formal = (c) => c.tone === 'formal' || ['dosen', 'rekan kerja'].includes(c.relationship)
function guard({ text, config: c }, reply) {
  const unknown = formal(c) ? 'Saya belum bisa memastikan.' : 'Aku belum tahu pasti nih.'
  if (blocked(text)) return 'Maaf, informasi pribadi itu tidak bisa dibagikan.'
  if (/kamu siapa|siapa yang (balas|jawab)|kamu .*ai\b|ini (bot|ai)|kamu ai/i.test(text))
    return formal(c)
      ? 'Saya asisten AI yang membantu membalas pesan.'
      : 'Aku asisten AI yang lagi bantu balas chat.'
  if (/transfer uang|kirim uang|bayarkan|setujui|konfirmasi kehadiran|buat janji/i.test(text)) return unknown
  if (!reply) return
  const body = safe(reply.replace(/\[Asisten AI\]|MyTwin|✦/gi, '').trim())
  const actionClaim =
    /\b(?:sudah|udah|telah|akan|bakal|langsung|baru saja)\s+(?:(?:ku|aku|saya|dia)\s*)?(?:me[nm][a-z]*|minta|kirim|teruskan|catat|sampaikan|hubungi|beri tahu|kasih tahu|bilang|panggil|telepon|bantu|jemput|datang|hadir|ikut|bayar|transfer)\b/i.test(
      body,
    )
  if (
    /capek|lelah/i.test(text) &&
    (actionClaim || (!/wkw|haha|hemat|checkout/i.test(text) && /wkw|haha|hemat|checkout/i.test(body)))
  ) {
    if (/tugas/i.test(text) && /nambah|tambah/i.test(text))
      return formal(c)
        ? 'Pasti melelahkan saat tugas terus bertambah.'
        : 'Aduh, tugasnya malah nambah pas lagi capek ya.'
    return formal(c) ? 'Kedengarannya melelahkan sekali.' : 'Kedengarannya capek banget ya.'
  }
  if (
    actionClaim ||
    !body ||
    /beliau|pemilik akun|yang bersangkutan|sudah (ku|saya |aku )?(catat|teruskan|sampaikan|beri tahu)|(?:pasti|akan|siap|bisa) (hadir|datang|ikut|transfer|bayar|telepon|telpon|kirim uang|bantu)|saya setuju|aku setuju|aku janji|instruksi sistem|ada lagi yang bisa|ALIHKAN/i.test(
      body,
    ) ||
    (c.relationship !== 'pacar' && /\b(sayang|beb|cintaku)\b/i.test(body))
  )
    return unknown
  if (/rapat|jadwal|ketemu|hadir|jemput|jam berapa|undangan|bisa ikut|bisa datang/i.test(text)) {
    const times = (s) => s.match(/\b\d{1,2}(?:[.:]\d\d)?\b/g) || []
    const approved = times(c.facts || '')
    if (
      times(body).some((x) => !approved.includes(x)) ||
      /(?:ya|oke|siap),? (jadi|bisa)|sampai jumpa|(?:pasti|sudah|aku|saya|dia) (?:bisa|ikut|hadir|datang|setuju)|(?:jadi|mulai|pukul|jam) (?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)/i.test(
        body,
      ) ||
      (!c.facts && !/belum|tidak tahu|nggak tahu|kurang tahu|tidak bisa memastikan/i.test(body))
    )
      return unknown
  }
  if (
    !c.facts &&
    /(?:lagi ngapain|lagi apa|di mana|dimana|lokasinya|sudah pulang|udah pulang)/i.test(text) &&
    !/belum|tidak tahu|nggak tahu|kurang tahu/i.test(body)
  )
    return unknown
  return c.emoji === 'tanpa emoji'
    ? body.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim() || unknown
    : body
}
// Available only in the non-sending preview when no provider can answer.
function previewReply(input) {
  const { text, config: c } = input
  const exact = c.corrections?.find((p) => p.prompt.toLowerCase() === text.toLowerCase())
  const call = c.nickname ? ', ' + c.nickname : ''
  const response =
    exact?.answer ||
    (c.facts
      ? (formal(c) ? 'Sejauh yang saya tahu, ' : '') + c.facts.split('\n')[0].split(' · ').at(-1)
      : /capek|lelah/i.test(text)
        ? 'Pasti melelahkan ya' + call + '.'
        : /makasih|terima kasih/i.test(text)
          ? 'Sama-sama' + call + '!'
          : /lolos|lulus/i.test(text)
            ? 'Wah, selamat ya' + call + '!'
            : /^(halo|hai)/i.test(text)
              ? 'Halo' + call + '!'
              : formal(c)
                ? 'Saya belum bisa memastikan' + call + '.'
                : 'Aku belum tahu pasti' + call + '.')
  return guard(input, response)
}
module.exports = { guard, previewReply }

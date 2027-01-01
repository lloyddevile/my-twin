(() => {
  // Each turn: partner's line, communicative goal, acceptable cues, optional example.
  const scenes = [
    [
      [
        ['Kom, besok bisa rapat?', 'Jangan mewakili keputusan pemilik. Sampaikan bahwa jadwal belum pasti.', /belum|blm|cek dulu|tunggu|konfirmasi dulu|pastikan dulu/, 'Belum pasti nih, tunggu kabar dari dia ya.'],
        ['Kami perlu bahas acara kampus.', 'Tanyakan satu detail rapat yang belum disebut.', /jam berapa|pukul berapa|di mana|dimana|lokasi|tempat|kapan|jam brp/, 'Rencananya jam berapa?']
      ],
      [
        ['Halo, ada yang mau disampaikan?', 'Ajak ketua komisariat membahas agenda.', /rapat|diskusi|bahas|kumpul|ketemu/, 'Pak Kom, bisa rapat soal acara kampus?'],
        ['Jadwalnya belum pasti. Usul waktunya kapan?', 'Tawarkan waktu tanpa memaksa.', /besok|lusa|pagi|siang|sore|malam|jam|pukul/, 'Kalau besok sore gimana?']
      ]
    ],
    [
      [
        ['Capek banget, revisi tugas lagi.', 'Akui perasaannya sebelum memberi saran.', /cap[eé]|berat|melelahkan|lelah|duh|yah|paham|ngerti|wajar|uras tenaga/, 'Duh, revisi terus pasti capek banget.'],
        ['Iya, aku cuma pengin cerita dulu.', 'Beri ruang untuk bercerita, tanpa menasihati.', /denger|dengar|cerita aja|cerita dulu|nyimak|simak|lanjut|di sini/, 'Cerita aja, aku dengerin.']
      ],
      [
        ['Gimana harimu?', 'Ceritakan perasaanmu dan apa yang terjadi.', /capek|sedih|lelah|kecewa|kesal|kesel|bingung|berat|cemas/, 'Aku kecewa, proposal ditolak lagi.'],
        ['Duh, berat ya. Mau didengarkan atau cari solusi bareng?', 'Sampaikan dukungan yang kamu butuhkan.', /denger|dengar|cerita|solusi|saran|temani|temenin|bantu/, 'Dengerin dulu aja ya.']
      ]
    ]
  ]
  const scene = byId('scene'), role = byId('role'), input = byId('attempt')
  const turns = byId('turns'), coach = byId('coach'), advance = byId('advance')
  const adopt = byId('adopt'), compare = byId('compare')
  let steps, index, contact, last
  function reset() {
    steps = scenes[scene.selectedIndex][role.selectedIndex]
    index = 0
    last = null
    contact = status.allowedNumber
    turns.textContent = 'Mitra: ' + steps[0][0]
    coach.textContent = '1/2 · ' + steps[0][1]
    input.value = ''
    input.disabled = advance.disabled = false
    adopt.hidden = compare.hidden = true
  }
  for (const field of [scene, role]) field.addEventListener('change', reset)
  byId('retry').onclick = reset
  byId('simulation-dialog').addEventListener('close', reset)
  simulate.addEventListener('click', reset)
  advance.onclick = () => {
    const answer = input.value.trim()
    const [line, goal, cues, example] = steps[index]
    const normalized = answer.toLowerCase().replace(/(.)\1{2,}/g, '$1')
    if (!cues.test(normalized)) {
      coach.textContent = 'Petunjuk: ' + goal + ' Contoh: “' + example + '” Coba lagi dengan kata-katamu.'
      return
    }
    last = { line, answer }
    turns.textContent += '\nKamu: ' + answer
    input.value = ''
    adopt.hidden = role.selectedIndex !== 0
    compare.hidden = false
    if (++index === steps.length) {
      coach.textContent = '2/2 · Selesai. Ulangi dengan ungkapan lain atau tukar peran.'
      input.disabled = advance.disabled = true
    } else {
      turns.textContent += '\nMitra: ' + steps[index][0]
      coach.textContent = '2/2 · ' + steps[index][1]
      input.focus()
    }
  }
  compare.onclick = () => {
    byId('simulation-input').value = role.selectedIndex ? last.answer : last.line
    byId('run-simulation').click()
    byId('simulation-result').scrollIntoView({ block: 'nearest' })
  }
  adopt.onclick = async () => {
    const draft = last.answer
    const number = contact
    byId('simulation-dialog').close()
    await openPage('style')
    if (byId('style').hidden || profile?.number !== number) return toast('Profil berubah. Ulangi latihan.')
    const field = document.querySelector('[name=example]')
    field.value = draft
    field.focus()
    toast('Tinjau contoh terakhir lalu pilih Simpan gaya balas untuk mengganti contoh lama.')
  }
  reset()
})()

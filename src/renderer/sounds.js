// Sons curtinhos gerados na hora (sem arquivos de áudio).
let ctx = null
let enabled = true
const tones = {
  live: [[523.25, 0], [659.25, 0.09], [783.99, 0.18]], // subindo: alguém entrou ao vivo / você começou
  join: [[587.33, 0], [880, 0.08]], // alguém começou a assistir
  leave: [[659.25, 0], [440, 0.08]], // alguém saiu
  end: [[783.99, 0], [587.33, 0.09], [392, 0.18]] // transmissão encerrada
}
function play (name) {
  if (!enabled || !tones[name]) return
  try {
    ctx = ctx || new AudioContext()
    if (ctx.state === 'suspended') ctx.resume()
    const t0 = ctx.currentTime + 0.01
    for (const [freq, at] of tones[name]) {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = freq
      g.gain.setValueAtTime(0, t0 + at)
      g.gain.linearRampToValueAtTime(0.12, t0 + at + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.22)
      o.connect(g).connect(ctx.destination)
      o.start(t0 + at); o.stop(t0 + at + 0.25)
    }
  } catch {}
}
export const sounds = { play, setEnabled: v => { enabled = !!v } }

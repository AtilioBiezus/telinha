// Um único AudioContext pro app todo (telas + sons), suspenso quando não tem nada tocando.
// Um AudioContext ativo mantém uma thread de áudio rodando mesmo em silêncio.
let ctx = null
let master = null
let active = 0 // quantas telas com som estão ligadas
let soundUntil = 0

function wake () { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}) }
function checkIdle () {
  if (ctx && ctx.state === 'running' && active === 0 && performance.now() > soundUntil) ctx.suspend().catch(() => {})
}

export function audioCtx () {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    master = ctx.createGain()
    master.connect(ctx.destination)
    setInterval(checkIdle, 5000)
    document.addEventListener('pointerdown', wake)
  }
  wake()
  return ctx
}
export function masterGain () { audioCtx(); return master }
export function holdAudio (delta) { active = Math.max(0, active + delta); if (delta > 0) wake() }
export function markSound (ms) { soundUntil = Math.max(soundUntil, performance.now() + ms) }

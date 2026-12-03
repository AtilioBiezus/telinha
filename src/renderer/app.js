/* DaTela — interface e lógica de rede.
 *
 * Como funciona:
 *  - Cada pessoa tem um PIN de 4 números e mantém uma "sala" aberta com esse PIN (ela é o anfitrião).
 *  - Seus amigos entram na sua sala em modo passivo: só se conectam a você (não entre si).
 *    Assim eles veem se você está online / ao vivo, o título do que está transmitindo e uma miniatura.
 *  - Quando alguém clica em "Assistir", você passa a enviar a tela só pra essa pessoa (igual ao Go Live).
 *  - Vídeo e áudio vão direto entre os PCs via WebRTC; os relays públicos só fazem a apresentação.
 */
import { joinRoom, relayStatus, DEFAULT_RELAYS } from 'telinha-net'
import { sounds } from './sounds.js'
import { audioCtx, masterGain, holdAudio } from './audio.js'

const D = window.desktop || null // ponte com o Electron (null na versão web)
const APP_ID = 'telinha-v2-desktop-8q3z7m2k'
const COLORS = ['#6d5efc', '#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#ec4899', '#8b5cf6', '#14b8a6', '#f97316', '#3b82f6', '#84cc16', '#64748b']
const RES = { 720: [1280, 720], 1080: [1920, 1080], 1440: [2560, 1440], 0: [0, 0] }
const KBPS = { '720-30': 3000, '720-60': 4500, '1080-30': 5000, '1080-60': 8000, '1440-30': 8000, '1440-60': 12000, '0-30': 10000, '0-60': 16000 }

// ---------------- utilidades ----------------
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const sleep = ms => new Promise(r => setTimeout(r, ms))
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v
    else if (k === 'text') el.textContent = v
    else if (k === 'style') el.setAttribute('style', v)
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid)
  return el
}
const store = {
  get (k, d) { try { const v = localStorage.getItem('telinha:' + k); return v === null ? d : JSON.parse(v) } catch { return d } },
  set (k, v) { try { localStorage.setItem('telinha:' + k, JSON.stringify(v)) } catch {} }
}
const randomPin = () => { const a = new Uint16Array(1); crypto.getRandomValues(a); return String(a[0] % 10000).padStart(4, '0') }
const isPin = p => /^\d{4}$/.test(String(p))
const cleanName = n => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Sem nome'
const cleanTitle = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60)
const cleanColor = c => COLORS.includes(c) ? c : COLORS[0]
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } }

function avatar (name, color, cls = '', status = null) {
  const el = h('span', { class: 'avatar ' + cls, style: `background:${cleanColor(color)}` }, (cleanName(name)[0] || '?').toUpperCase())
  if (status) el.append(h('span', { class: 'status ' + status }))
  return el
}

function toast (text, { kind = 'info', ms = 5000, action = null } = {}) {
  const el = h('div', { class: 'toast ' + kind }, h('span', { class: 't-text', text }))
  if (action) el.append(h('button', { class: 'btn small primary', text: action.label, onclick: () => { action.run(); close() } }))
  $('#toasts').append(el)
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300) }
  setTimeout(close, ms)
}

// ---------------- configurações ----------------
const DEFAULTS = {
  res: '1080', fps: 30, prio: 'motion', audio: true, codec: 'H264', selfPreview: true,
  notifLive: true, notifViewer: true, notifAdded: true, sounds: true,
  keyStream: 'CommandOrControl+Shift+S', keyMute: 'CommandOrControl+Shift+M',
  autostart: false, tray: true, muteAll: false, turn: { urls: '', username: '', credential: '' }, relays: '', recvMax: 'auto', offline: false
}
const S = { ...DEFAULTS, ...store.get('settings', {}) }
const saveSettings = () => store.set('settings', S)
const me = {
  name: store.get('name', null) || 'Jogador ' + Math.floor(Math.random() * 900 + 100),
  color: store.get('color', null) || COLORS[Math.floor(Math.random() * COLORS.length)],
  pin: store.get('pin', null) || randomPin()
}
store.set('name', me.name); store.set('color', me.color); store.set('pin', me.pin)
let friends = store.get('friends', []) // [{pin, nick, name, color}]
const saveFriends = () => store.set('friends', friends)
const friendOf = pin => friends.find(f => f.pin === pin)
const displayName = conn => friendOf(conn.pin)?.nick || conn.info?.name || friendOf(conn.pin)?.name || 'PIN ' + conn.pin

// ---------------- WebRTC: áudio estéreo + preferência de codec ----------------
function preferVideoCodec (sdp, codec) {
  return sdp.split(/(?=\r\nm=)/).map(sec => {
    const m = sec.match(/m=video (\d+) ([^ ]+) ([\d ]+)/)
    if (!m) return sec
    const pts = m[3].trim().split(' ')
    const names = {}; const apt = {}
    for (const r of sec.matchAll(/a=rtpmap:(\d+) ([^/\r\n]+)/g)) names[r[1]] = r[2].toUpperCase()
    for (const r of sec.matchAll(/a=fmtp:(\d+) apt=(\d+)/g)) apt[r[1]] = r[2]
    const want = new Set(pts.filter(p => names[p] === codec))
    if (!want.size) return sec
    for (const p of pts) if (apt[p] && want.has(apt[p])) want.add(p)
    const order = [...pts.filter(p => want.has(p)), ...pts.filter(p => !want.has(p))]
    return sec.replace(m[0], `m=video ${m[1]} ${m[2]} ${order.join(' ')}`)
  }).join('')
}
function stereoOpus (sdp) {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i)
  if (!m) return sdp
  return sdp.replace(new RegExp(`a=fmtp:${m[1]} ([^\\r\\n]*)`), (_, params) => {
    const p = params.split(';').map(x => x.trim()).filter(x => x && !/^(stereo|sprop-stereo|maxaveragebitrate)=/.test(x))
    p.push('stereo=1', 'sprop-stereo=1', 'maxaveragebitrate=256000')
    return `a=fmtp:${m[1]} ${p.join(';')}`
  })
}
class TelinhaPC extends RTCPeerConnection {
  addTrack (track, ...streams) {
    const sender = super.addTrack(track, ...streams)
    if (track.kind === 'video') {
      try {
        const t = this.getTransceivers().find(x => x.sender === sender)
        const caps = RTCRtpReceiver.getCapabilities('video')?.codecs || []
        const want = 'video/' + (this._codec || S.codec).toLowerCase()
        if (t && caps.some(c => c.mimeType.toLowerCase() === want)) {
          t.setCodecPreferences([...caps.filter(c => c.mimeType.toLowerCase() === want), ...caps.filter(c => c.mimeType.toLowerCase() !== want)])
        }
      } catch {}
    }
    return sender
  }

  setRemoteDescription (desc, ...rest) {
    try { if (desc && desc.sdp) desc = { type: desc.type, sdp: preferVideoCodec(stereoOpus(desc.sdp), this._codec || S.codec) } } catch {}
    return super.setRemoteDescription(desc, ...rest)
  }
}

function roomConfig (pin, passive) {
  const cfg = { appId: APP_ID, password: 'telinha-pin-' + pin, rtcPolyfill: TelinhaPC, passive, relayUrls: customRelays() }
  const t = S.turn
  if (t && t.urls) cfg.turnConfig = [{ urls: t.urls.split(',').map(s => s.trim()).filter(Boolean), username: t.username || undefined, credential: t.credential || undefined }]
  return cfg
}

function customRelays () {
  return String(S.relays || '').split(/[\s,]+/).map(x => x.trim()).filter(x => /^wss?:\/\//.test(x))
}
// O indicador do canto mostra quantos relays de descoberta estão conectados de verdade.
let netStartedAt = Date.now()
function setNet () {
  const el = $('#net')
  let list = []
  try { list = relayStatus() } catch {}
  const open = list.filter(r => r.open).length
  const state = S.offline ? 'offline' : open ? 'online' : (Date.now() - netStartedAt > 12000 ? 'offline' : 'connecting')
  el.dataset.state = state
  el.querySelector('span').textContent = S.offline ? 'Modo offline' : state === 'online' ? `Conectado (${open}/${list.length} relays)` : state === 'offline' ? 'Sem conexão com os relays' : 'Conectando…'
  if ($('#settingsModal').open) renderRelayList(list)
}
setInterval(setNet, 2000)
function renderRelayList (list = relayStatus()) {
  const ul = $('#relayList')
  if (!ul) return
  ul.textContent = ''
  for (const r of list) ul.append(h('li', {}, h('i', { class: r.open ? 'ok' : 'bad' }), r.url.replace(/^wss?:\/\//, '')))
}
function diagnostics () {
  const lines = [`DaTela ${navigator.userAgent.includes('Electron') ? 'desktop' : 'web'} · ${new Date().toLocaleString()}`, `Meu PIN: ${me.pin}`]
  try { for (const r of relayStatus()) lines.push(`relay ${r.open ? 'OK ' : 'FALHOU'} ${r.url}`) } catch {}
  lines.push(`Minha sala: ${host.room ? Object.keys(host.room.getPeers()).length : 0} conectado(s) · ao vivo: ${!!host.stream}`)
  for (const c of conns.values()) lines.push(`PIN ${c.pin}: ${c.online ? 'online' : 'não encontrado'} · peers ${Object.keys(c.room.getPeers()).length} · ao vivo ${!!c.info?.live} · assistindo ${c.watching} · vídeo ${!!c.stream}`)
  lines.push(`TURN: ${S.turn.urls ? 'configurado' : 'não'}`)
  return lines.join('\n')
}
let p2pWarned = false
function onRoomError (err) {
  console.warn('[telinha]', err)
  if (err.code === 'relay-failed') setNet()
  if (err.code === 'peer-connect-failed' && !p2pWarned) {
    p2pWarned = true
    toast(err.turnConfigured
      ? 'Não consegui conectar com uma pessoa nem pelo TURN. Confira Configurações → Rede.'
      : 'Não consegui conectar direto com uma pessoa (a rede dela pode bloquear P2P). Se repetir, configure um TURN em Configurações → Rede.', { kind: 'warn', ms: 9000 })
  }
}

// =====================================================================
//  ANFITRIÃO — a sua sala (seu PIN)
// =====================================================================
const host = {
  room: null, act: null, thumbAct: null, nonce: Math.random(),
  guests: new Map(), // peerId -> {name, color, pin, watching, userId}
  sentTo: new Set(), kicked: new Set(), offeredBack: new Set(),
  stream: null, title: '', quality: '', lastThumb: null, thumbTimer: null, statsTimer: null, lastSource: store.get('lastSource', null)
}

function hostState () {
  const viewers = [...host.guests.values()].filter(g => g.watching).map(g => ({ name: g.name, color: g.color }))
  return { t: 'state', name: me.name, color: me.color, pin: me.pin, nonce: host.nonce, live: !!host.stream, title: host.title, quality: host.quality, viewers }
}
const broadcastState = debounce(() => { host.act?.send(hostState()).catch(() => {}) }, 120)

function openHostRoom () {
  closeHostRoom()
  if (S.offline) return
  const room = joinRoom(roomConfig(me.pin, false), 'pin-' + me.pin)
  const act = room.makeAction('m')
  const thumbAct = room.makeAction('thumb')
  Object.assign(host, { room, act, thumbAct })
  room.onError(onRoomError)
  room.onPeerJoin(({ peerId }) => {
    act.send(hostState(), { target: peerId }).catch(() => {})
    if (host.stream && host.lastThumb) thumbAct.send(host.lastThumb, { target: peerId }).catch(() => {})
    else if (host.stream) setTimeout(sendThumb, 500)
  })
  room.onPeerLeave(({ peerId }) => {
    const g = host.guests.get(peerId)
    host.guests.delete(peerId); host.sentTo.delete(peerId)
    if (g?.watching) { sounds.play('leave'); broadcastState(); updateCaptureRate() }
    renderLiveBar()
  })
  act.onMessage((d, { peerId, userId }) => {
    if (!d || typeof d !== 'object' || host.room !== room) return
    if (d.t === 'hello') onGuestHello(d, peerId, userId)
    else if (d.t === 'fallback') fallbackCodec(peerId)
    else if (d.t === 'lower') lowerFor(peerId)
    else if (d.t === 'black') warnBlack(host.guests.get(peerId)?.name)
    else if (d.t === 'state' && d.pin === me.pin && typeof d.nonce === 'number' && d.nonce > host.nonce) {
      toast('Outra pessoa estava usando o mesmo PIN. Gerei um novo pra você — passe ele pros amigos.', { kind: 'warn', ms: 9000 })
      changePin()
    }
  })
  renderMe()
}

function closeHostRoom () {
  if (!host.room) return
  const r = host.room
  host.room = null; host.act = null; host.thumbAct = null
  host.guests.clear(); host.sentTo.clear()
  r.leave().catch(() => {})
  renderLiveBar()
}

function onGuestHello (d, peerId, userId) {
  if (host.kicked.has(userId)) { host.act.send({ t: 'kick' }, { target: peerId }).catch(() => {}); return }
  const prev = host.guests.get(peerId)
  const g = { name: cleanName(d.name), color: cleanColor(d.color), pin: isPin(d.pin) ? d.pin : null, watching: !!d.watching, userId, maxH: Math.max(0, Number(d.maxH) || 0), maxFps: Math.max(0, Number(d.maxFps) || 0), lower: prev?.lower || 0 }
  host.guests.set(peerId, g)

  // alguém te adicionou e você ainda não tem a pessoa: oferecer adicionar de volta (uma vez por sessão)
  if (!prev && g.pin && g.pin !== me.pin && !friendOf(g.pin) && !host.offeredBack.has(g.pin)) {
    host.offeredBack.add(g.pin)
    if (S.notifAdded) toast(`${g.name} (PIN ${g.pin}) te adicionou.`, { ms: 12000, action: { label: 'Adicionar de volta', run: () => addFriend(g.pin, g.name, g.color) } })
  }
  if (g.watching && !prev?.watching) {
    sounds.play('join')
    if (S.notifViewer) toast(`👀 ${g.name} está assistindo sua tela`)
    if (host.stream) sendStreamTo(peerId)
  } else if (!g.watching && prev?.watching) {
    sounds.play('leave')
    stopSendingTo(peerId)
  }
  if (prev && (prev.maxH !== g.maxH || prev.maxFps !== g.maxFps)) tunePeer(peerId)
  if (!prev || prev.watching !== g.watching) updateCaptureRate()
  if (!prev || prev.watching !== g.watching || prev.name !== g.name || prev.color !== g.color) broadcastState()
  renderLiveBar()
}

// Quem assiste avisou que não consegue mostrar o vídeo: troca o codec só pra essa pessoa.
const FALLBACK_ORDER = ['VP8', 'VP9', 'H264']
async function fallbackCodec (peerId) {
  const pc = host.room?.getPeers()[peerId]?.connection
  if (!pc || !host.stream) return
  const vt = host.stream.getVideoTracks()[0]
  const sender = pc.getSenders().find(x => x.track && x.track === vt)
  const current = pc._codec || S.codec
  const next = FALLBACK_ORDER.find(c => c !== current && !(pc._tried || []).includes(c))
  if (!next) return
  pc._tried = [...(pc._tried || []), current]
  pc._codec = next
  console.info('[telinha] trocando codec para', next, 'p/', peerId)
  // 1º: troca direto no envio (Chrome recente), sem renegociar
  try {
    const p = sender.getParameters()
    const codec = (p.codecs || []).find(c => c.mimeType.toLowerCase() === 'video/' + next.toLowerCase())
    if (codec && p.encodings?.length) { p.encodings[0].codec = codec; await sender.setParameters(p); return }
  } catch (e) { console.warn('troca direta de codec falhou', e) }
  // 2º: reenvia a transmissão pra essa pessoa já com o codec novo
  stopSendingTo(peerId)
  await sleep(600)
  sendStreamTo(peerId)
}

function lowerFor (peerId) {
  const g = host.guests.get(peerId)
  if (!g || g.lower >= 3) return
  g.lower++
  console.info('[telinha] reduzindo qualidade pra', g.name, 'nível', g.lower)
  tunePeer(peerId)
}

let blackWarnedAt = 0
function warnBlack (who) {
  if (!host.stream || Date.now() - blackWarnedAt < 60000) return
  blackWarnedAt = Date.now()
  toast(`A sua tela está chegando preta${who ? ' pra ' + who : ''}. Isso costuma ser o Windows/navegador capturando pela placa de vídeo errada. Tente: transmitir uma janela em vez da tela inteira, ou desligar a "aceleração gráfica" do navegador (Configurações → Sistema) e reabrir.`, { kind: 'warn', ms: 20000 })
}

// Confere se um vídeo está todo preto (amostra pequena, barato)
const blackCanvas = document.createElement('canvas'); blackCanvas.width = 32; blackCanvas.height = 18
function isBlackCanvas (canvas) {
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data
  let max = 0
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2])
  return max < 14
}
function isBlackFrame (video) {
  if (!video.videoWidth || video.paused) return false
  try {
    const g = blackCanvas.getContext('2d', { willReadFrequently: true })
    g.drawImage(video, 0, 0, 32, 18)
    const d = g.getImageData(0, 0, 32, 18).data
    let max = 0
    for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2])
    return max < 14
  } catch { return false }
}

async function sendStreamTo (peerId) {
  const s = host.stream
  if (!s || !host.room || host.sentTo.has(peerId)) return
  host.sentTo.add(peerId)
  try {
    await host.room.addStream(s, { target: peerId, metadata: { kind: 'screen' } })
    tunePeer(peerId)
  } catch (e) { host.sentTo.delete(peerId); console.warn('addStream', e) }
}
function stopSendingTo (peerId) {
  if (host.stream && host.sentTo.has(peerId)) { try { host.room.removeStream(host.stream, { target: peerId }) } catch {} }
  host.sentTo.delete(peerId)
}

// Ajusta bitrate/fps de envio. A renegociação pode desfazer, então reaplica quando estabiliza.
const tunedPCs = new WeakSet()
async function tunePeer (peerId) {
  const pc = host.room?.getPeers()[peerId]?.connection
  if (!pc) return
  pc._peerId = peerId
  if (!tunedPCs.has(pc)) {
    tunedPCs.add(pc)
    pc.addEventListener('signalingstatechange', () => { if (pc.signalingState === 'stable') setTimeout(() => applyTuning(pc), 50) })
  }
  for (const delay of [0, 800, 2500]) { await sleep(delay); await applyTuning(pc) }
}
function currentKbps () {
  const base = KBPS[`${S.res}-${S.fps >= 60 ? 60 : 30}`] || 5000
  return S.fps <= 15 ? Math.round(base * 0.6) : base
}
// Qualidade por pessoa: respeita o limite que quem assiste pediu e as reduções automáticas.
function peerLimits (peerId, track) {
  const g = host.guests.get(peerId) || {}
  const h = track.getSettings?.().height || Number(S.res) || 1080
  let scale = 1; let fps = S.fps; let kbps = currentKbps()
  if (g.maxH && h > g.maxH) scale = h / g.maxH
  if (g.maxFps) fps = Math.min(fps, g.maxFps)
  const lower = g.lower || 0
  if (lower >= 1) { fps = Math.min(fps, 30); scale = Math.max(scale, h / 1080) }
  if (lower >= 2) scale = Math.max(scale, h / 720)
  if (lower >= 3) { scale = Math.max(scale, h / 540); fps = Math.min(fps, 24) }
  scale = Math.max(1, Math.round(scale * 100) / 100)
  kbps = Math.round(kbps / (scale * scale) * (fps < S.fps ? 0.7 : 1))
  return { scale, fps, kbps: Math.max(800, kbps) }
}
async function applyTuning (pc) {
  const s = host.stream
  if (!s || pc.connectionState === 'closed') return
  const ids = new Set(s.getTracks().map(t => t.id))
  const deg = S.prio === 'motion' ? 'maintain-framerate' : 'maintain-resolution'
  for (const sender of pc.getSenders()) {
    if (!sender.track || !ids.has(sender.track.id)) continue
    const p = sender.getParameters()
    if (!p.encodings?.length) continue
    const isVideo = sender.track.kind === 'video'
    const lim = isVideo ? peerLimits(pc._peerId, sender.track) : null
    const want = isVideo ? lim.kbps * 1000 : 256000
    const e = p.encodings[0]
    if (e.maxBitrate === want && (!isVideo || (e.maxFramerate === lim.fps && (e.scaleResolutionDownBy || 1) === lim.scale && (!p.degradationPreference || p.degradationPreference === deg)))) continue
    const fill = (q, withDeg) => {
      q.encodings[0].maxBitrate = want
      if (isVideo) { q.encodings[0].maxFramerate = lim.fps; q.encodings[0].scaleResolutionDownBy = lim.scale; if (withDeg) q.degradationPreference = deg; else delete q.degradationPreference }
      return q
    }
    try { await sender.setParameters(fill(p, true)) } catch (first) {
      // cada setParameters precisa de um getParameters novo, mesmo depois de uma tentativa que falhou
      try { await sender.setParameters(fill(sender.getParameters(), false)) } catch (err) { console.warn('setParameters', first?.name, first?.message, '| sem degradationPreference:', err?.message) }
    }
  }
}

// Sem ninguém assistindo, a captura cai pra 5 fps (só alimenta a prévia e a miniatura).
function updateCaptureRate () {
  const vt = host.stream?.getVideoTracks()[0]
  if (!vt || vt.readyState !== 'live') return
  const watchers = [...host.guests.values()].some(g => g.watching)
  const want = watchers ? S.fps : 5
  if (host._capFps === want) return
  host._capFps = want
  const v = { ...captureConstraints().video, frameRate: { ideal: want, max: want } }
  delete v.displaySurface
  vt.applyConstraints(v).catch(e => console.warn('applyConstraints', e))
}

// ----- começar / parar transmissão -----
function captureConstraints () {
  const [w, hgt] = RES[S.res] || RES[1080]
  const video = { frameRate: { ideal: S.fps, max: S.fps } }
  if (w) { video.width = { max: w }; video.height = { max: hgt } }
  // Na versão web: abre o seletor do navegador já na aba "Tela inteira" (é a que leva o som no Chrome)
  if (!D) video.displaySurface = 'monitor'
  const audio = S.audio
    ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000, suppressLocalAudioPlayback: false, restrictOwnAudio: true }
    : false
  return { video, audio, systemAudio: S.audio ? 'include' : 'exclude', selfBrowserSurface: 'exclude', surfaceSwitching: 'include', monitorTypeSurfaces: 'include', preferCurrentTab: false }
}

// ---- som de um aplicativo só (desktop, Windows 11): o processo principal manda PCM e aqui vira trilha ----
let appAudioOS = false
let appAudioGen = 0 // cada captura nova invalida a limpeza da anterior (troca de janela ao vivo)
const canAppAudio = () => appAudioOS && typeof MediaStreamTrackGenerator === 'function' && typeof AudioData === 'function'

function attachAppAudio (stream) {
  const myGen = ++appAudioGen
  const gen = new MediaStreamTrackGenerator({ kind: 'audio' })
  gen.contentHint = 'music'
  const writer = gen.writable.getWriter()
  let ts = 0
  const off = D.onAppAudio(chunk => {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk)
    const frames = bytes.byteLength >> 2 // 16 bits × 2 canais
    if (!frames) return
    const now = performance.now() * 1000
    if (ts < now - 200000) ts = now // depois de um trecho em silêncio (sem pacotes), realinha o relógio
    try {
      writer.write(new AudioData({ format: 's16', sampleRate: 48000, numberOfChannels: 2, numberOfFrames: frames, timestamp: ts, data: bytes })).catch(() => {})
    } catch {}
    ts += frames * 1e6 / 48000
  })
  stream.addTrack(gen)
  stream._cleanup = () => { off(); if (myGen === appAudioGen) D.stopAppAudio(); writer.close().catch(() => {}) }
}

async function startShare (source) {
  if (S.offline) { toast('Você está no modo offline (Configurações → Rede). Desligue pra transmitir.', { kind: 'warn' }); return false }
  if (!navigator.mediaDevices?.getDisplayMedia) { toast('Este dispositivo não consegue transmitir a tela.', { kind: 'error' }); return false }
  let appAudio = false
  if (D && source) {
    const r = await D.selectSource({ id: source.id, name: source.name, audio: S.audio, appAudio: canAppAudio() })
    appAudio = !!r?.appAudio
    if (r?.fallback) toast('Não deu pra pegar só o som deste aplicativo. Vai o som do PC inteiro.', { kind: 'warn' })
  }
  let stream
  try {
    const opts = captureConstraints()
    if (appAudio) opts.audio = false
    try {
      // Navegador: pede o som só da janela escolhida (windowAudio: 'window'). Hoje o Chrome ainda não aceita esse
      // valor e recusa com TypeError antes de abrir o seletor; aí cai no pedido normal (som do PC inteiro).
      stream = await navigator.mediaDevices.getDisplayMedia(D || !S.audio ? opts : { ...opts, windowAudio: 'window' })
    } catch (e) {
      if (e.name !== 'TypeError' || D || !S.audio) throw e
      stream = await navigator.mediaDevices.getDisplayMedia(opts)
    }
  } catch (e) {
    if (appAudio) D.stopAppAudio()
    if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast('Não foi possível capturar a tela: ' + e.message, { kind: 'error' })
    return false
  }
  if (appAudio) attachAppAudio(stream)
  const vt = stream.getVideoTracks()[0]
  if (vt) vt.contentHint = S.prio === 'motion' ? 'motion' : 'detail'
  const wasLive = !!host.stream
  if (host.stream) dropHostStream(host.stream)
  host.stream = stream
  host._capFps = S.fps
  host.title = cleanTitle(source?.name || (D ? vt?.label : '') || 'Tela compartilhada')
  host.quality = `${S.res === '0' ? 'Original' : S.res + 'p'} · ${S.fps} fps`
  if (source) { host.lastSource = { id: source.id, name: source.name }; store.set('lastSource', host.lastSource) }
  vt?.addEventListener('ended', () => { if (host.stream === stream) stopShare() })

  for (const [peerId, g] of host.guests) if (g.watching) sendStreamTo(peerId)
  broadcastState()
  updateCaptureRate()
  clearInterval(host.thumbTimer)
  setTimeout(sendThumb, 1500)
  host.thumbTimer = setInterval(sendThumb, 15000)
  host.blackCount = 0
  clearInterval(host.blackTimer)
  let checks = 0
  host.blackTimer = setInterval(async () => {
    if (!host.stream || ++checks > 12) return clearInterval(host.blackTimer) // só no primeiro minuto
    const small = await grabSmall(32, 18)
    host.blackCount = small && isBlackCanvas(small) ? host.blackCount + 1 : 0
    if (host.blackCount === 3) warnBlack(null)
  }, 5000)
  clearInterval(host.statsTimer)
  host.statsTimer = setInterval(updateHostStats, 2000)
  if (!wasLive) sounds.play('live')
  D?.setLive({ live: true, title: host.title })
  if (S.audio && !stream.getAudioTracks().length) toast('Transmitindo sem som: o Windows não liberou o áudio dessa fonte.', { kind: 'warn' })
  if (S.audio && stream.getAudioTracks()[0]?.getSettings?.().restrictOwnAudio === false) {
    toast('Atenção: o som das telas que você está assistindo pode voltar (eco) pra quem transmite. Se acontecer, silencie as telas enquanto transmite.', { kind: 'warn', ms: 9000 })
  }
  renderAll()
  return true
}

function dropHostStream (s) {
  if (host.room && host.sentTo.size) { try { host.room.removeStream(s, { target: [...host.sentTo] }) } catch {} }
  host.sentTo.clear()
  s._cleanup?.()
  s.getTracks().forEach(t => t.stop())
}

function stopShare () {
  const s = host.stream
  if (!s) return
  host.stream = null; host.title = ''; host.lastThumb = null
  dropHostStream(s)
  clearInterval(host.thumbTimer); clearInterval(host.statsTimer); clearInterval(host.blackTimer)
  $('#hostVideo').srcObject = null
  host._ic = null
  broadcastState()
  sounds.play('end')
  D?.setLive({ live: false })
  renderAll()
}

// Pega um quadro da captura direto (ImageCapture), sem precisar de um <video> tocando o tempo todo.
async function grabSmall (w, hgt) {
  const vt = host.stream?.getVideoTracks()[0]
  if (!vt || vt.readyState !== 'live') return null
  let src = null; let sw = 0; let sh = 0
  try {
    if (window.ImageCapture) {
      if (!host._ic || host._ic.track !== vt) host._ic = new ImageCapture(vt)
      src = await host._ic.grabFrame(); sw = src.width; sh = src.height
    }
  } catch { src = null }
  if (!src) { // plano B: <video> escondido
    const v = $('#hostVideo')
    if (v.srcObject !== host.stream) { v.srcObject = host.stream; await v.play().catch(() => {}); await sleep(300) }
    if (!v.videoWidth) return null
    src = v; sw = v.videoWidth; sh = v.videoHeight
  }
  const c = document.createElement('canvas'); c.width = w; c.height = hgt
  const g = c.getContext('2d', { willReadFrequently: w <= 64 })
  g.fillStyle = '#000'; g.fillRect(0, 0, w, hgt)
  const r = Math.min(w / sw, hgt / sh)
  g.drawImage(src, (w - sw * r) / 2, (hgt - sh * r) / 2, sw * r, sh * r)
  src.close?.()
  return c
}

async function sendThumb () {
  if (!host.stream || !host.guests.size) return // ninguém online pra ver a miniatura
  const c = await grabSmall(320, 180)
  if (!c) return
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.6))
  if (!blob || !host.stream) return
  host.lastThumb = blob
  host.thumbAct?.send(blob).catch(() => {})
}

async function updateHostStats () {
  if (!host.stream || !host.room) return
  let bytes = 0; let best = null; let codecName = ''
  for (const id of host.sentTo) {
    const pc = host.room.getPeers()[id]?.connection
    if (!pc) continue
    let rep; try { rep = await pc.getStats() } catch { continue }
    const codecs = {}
    rep.forEach(s => { if (s.type === 'codec') codecs[s.id] = s })
    rep.forEach(s => {
      if (s.type !== 'outbound-rtp') return
      bytes += s.bytesSent || 0
      if (s.kind === 'video' && (!best || (s.frameWidth || 0) > (best.frameWidth || 0))) { best = s; codecName = codecs[s.codecId]?.mimeType?.split('/')[1] || '' }
    })
  }
  const now = performance.now()
  let up = 0
  if (host._lastBytes != null && now > host._lastTs && bytes >= host._lastBytes) up = (bytes - host._lastBytes) * 8 / ((now - host._lastTs) / 1000) / 1e6
  host._lastBytes = bytes; host._lastTs = now
  const vt = host.stream.getVideoTracks()[0]?.getSettings() || {}
  const parts = []
  if (best?.frameWidth) parts.push(`${best.frameWidth}×${best.frameHeight}`)
  else if (vt.width) parts.push(`${vt.width}×${vt.height}`)
  if (best?.framesPerSecond) parts.push(`${Math.round(best.framesPerSecond)} fps`)
  if (codecName) parts.push(codecName + (best?.powerEfficientEncoder ? ' (placa)' : ''))
  if (host.sentTo.size) parts.push(`↑ ${up.toFixed(1)} Mbps`)
  $('#lbStats').textContent = parts.join(' · ') || host.quality
}

function kick (peerId) {
  const g = host.guests.get(peerId)
  if (!g) return
  host.act?.send({ t: 'kick' }, { target: peerId }).catch(() => {})
  if (g.userId) host.kicked.add(g.userId)
  stopSendingTo(peerId)
  g.watching = false
  broadcastState(); renderLiveBar()
  toast(`${g.name} não recebe mais a sua tela (até você reiniciar o DaTela).`)
}

function changePin () {
  let p = randomPin()
  while (p === me.pin || friendOf(p) || conns.has(p)) p = randomPin()
  me.pin = p; store.set('pin', p)
  host.nonce = Math.random()
  openHostRoom()
  renderAll()
}

// =====================================================================
//  AMIGOS / ASSISTIR — salas dos outros (você entra passivo)
// =====================================================================
const conns = new Map() // pin -> conexão
let focusKey = null
let ctx = null; let master = null

function connect (pin) {
  if (conns.has(pin)) return conns.get(pin)
  if (S.offline) return null
  const room = joinRoom(roomConfig(pin, true), 'pin-' + pin)
  const act = room.makeAction('m')
  const thumbAct = room.makeAction('thumb')
  const c = { pin, room, act, hostPeerId: null, info: null, online: false, seen: false, watching: false, stream: null, tile: null, thumbUrl: null, audio: null, pop: null, waitTimer: null, statsTimer: null, showStats: false }
  conns.set(pin, c)
  room.onError(onRoomError)
  room.onPeerJoin(({ peerId }) => { sendHello(c, peerId) })
  room.onPeerLeave(({ peerId }) => {
    if (peerId !== c.hostPeerId) return
    c.hostPeerId = null; c.online = false
    if (c.info) c.info.live = false
    if (c.watching) { attach(c, null); setTileMsg(c, `${displayName(c)} saiu. A tela volta sozinha quando ${displayName(c)} voltar.`) }
    setThumb(c, null)
    renderAll()
  })
  act.onMessage((d, { peerId }) => {
    if (!d || typeof d !== 'object' || conns.get(pin) !== c) return
    if (d.t === 'state' && d.pin === pin) onHostState(c, d, peerId)
    else if (d.t === 'kick' && peerId === c.hostPeerId) {
      toast(`${displayName(c)} parou de enviar a tela pra você.`, { kind: 'warn' })
      stopWatching(c, true)
    }
  })
  thumbAct.onMessage((data, { peerId }) => {
    if (peerId !== c.hostPeerId) return
    const blob = data instanceof Blob ? data : new Blob([data], { type: 'image/jpeg' })
    setThumb(c, blob)
    renderHome()
  })
  room.onPeerStream((stream, { peerId, metadata }) => {
    if (metadata?.kind !== 'screen' || !c.watching) return
    if (c.hostPeerId && peerId !== c.hostPeerId) return
    attach(c, stream)
  })
  return c
}

function disconnect (c) {
  if (!c) return
  if (c.watching) stopWatching(c, true, true)
  clearTimeout(c.waitTimer)
  setThumb(c, null)
  conns.delete(c.pin)
  c.room.leave().catch(() => {})
  renderAll()
}

function sendHello (c, target) {
  const r = desiredRecv(c)
  c._recv = r.h + '/' + r.fps
  c.act.send({ t: 'hello', name: me.name, color: me.color, pin: me.pin, watching: c.watching, maxH: r.h, maxFps: r.fps }, target ? { target } : undefined).catch(() => {})
}

// Pede ao anfitrião só a resolução que cabe no espaço da tela aqui (igual ao Discord):
// tela pequena na faixa ou janela escondida = 360p a 15 fps (o som continua normal).
const TIERS = [360, 540, 720, 1080, 1440]
function userCapH () { return S.recvMax === 'auto' ? 0 : Number(S.recvMax) }
function capped (h) { const cap = userCapH(); return cap && (!h || h > cap) ? cap : h }
function desiredRecv (c) {
  const low = { h: 360, fps: 15 }
  if (!c.watching) return low
  if (c.pop && !c.pop.w.closed) return { h: capped(0), fps: 0 }
  if (document.hidden || $('#stageView').classList.contains('hidden') || !c.tile) return low
  const fs = document.fullscreenElement
  if (fs && fs.contains(c.tile.root)) return { h: capped(0), fps: 0 }
  if (fs) return low
  if (c.tile.root.parentNode === $('#strip')) return low
  const px = c.tile.root.clientHeight * (window.devicePixelRatio || 1)
  if (!px) return { h: capped(0), fps: 0 }
  const tier = TIERS.find(t => t >= px * 0.9) || 0
  return { h: capped(tier), fps: 0 }
}
const updateRecvAll = debounce(() => {
  for (const c of conns.values()) {
    if (!c.watching || !c.hostPeerId) continue
    const r = desiredRecv(c)
    if (c._recv !== r.h + '/' + r.fps) sendHello(c, c.hostPeerId)
  }
}, 400)

function onHostState (c, d, peerId) {
  const prevLive = !!c.info?.live
  const firstState = !c.seen
  c.hostPeerId = peerId
  c.online = true
  c.seen = true
  c.info = { name: cleanName(d.name), color: cleanColor(d.color), live: !!d.live, title: cleanTitle(d.title), quality: String(d.quality || ''), viewers: Array.isArray(d.viewers) ? d.viewers.slice(0, 20).map(v => ({ name: cleanName(v.name), color: cleanColor(v.color) })) : [] }
  clearTimeout(c.waitTimer)
  const f = friendOf(c.pin)
  if (f && (f.name !== c.info.name || f.color !== c.info.color)) { f.name = c.info.name; f.color = c.info.color; saveFriends() }

  if (c.info.live && !prevLive && !firstState && !c.watching) {
    sounds.play('live')
    if (S.notifLive) {
      const body = c.info.title ? `Transmitindo: ${c.info.title}` : 'Começou a transmitir a tela'
      if (D && document.hidden) D.notify({ title: `${displayName(c)} está ao vivo`, body, tag: c.pin })
      else if (!D && document.hidden && window.Notification?.permission === 'granted') new Notification(`${displayName(c)} está ao vivo`, { body })
      toast(`🔴 ${displayName(c)} entrou ao vivo${c.info.title ? ': ' + c.info.title : ''}`, { kind: 'live', ms: 10000, action: { label: 'Assistir', run: () => watch(c.pin) } })
    }
  }
  if (!c.info.live) {
    setThumb(c, null)
    if (c.watching) { attach(c, null); setTileMsg(c, `${displayName(c)} está online, mas não está transmitindo agora. A tela aparece sozinha quando começar.`) }
  } else if (c.watching && !c.stream) setTileMsg(c, `Conectando na tela de ${displayName(c)}…`)
  renderAll()
}

function setThumb (c, blob) {
  if (c.thumbUrl) URL.revokeObjectURL(c.thumbUrl)
  c.thumbUrl = blob ? URL.createObjectURL(blob) : null
}

// ----- assistir -----
function watch (pin) {
  pin = String(pin).trim()
  if (!isPin(pin)) { toast('O PIN tem 4 números.', { kind: 'warn' }); return }
  if (pin === me.pin) { toast('Esse é o seu próprio PIN 😄', { kind: 'warn' }); return }
  const c = connect(pin)
  if (!c) { toast('Você está no modo offline (Configurações → Rede).', { kind: 'warn' }); return }
  if (!c.watching) {
    c.watching = true
    ensureAudio()
    createTile(c)
    if (!c.online) {
      setTileMsg(c, `Procurando o PIN ${pin}…`)
      c.waitTimer = setTimeout(() => { if (!c.online) setTileMsg(c, `Ninguém online com o PIN ${pin} agora. Fico esperando aqui — a tela aparece quando a pessoa abrir o DaTela.`) }, 15000)
    } else if (!c.info?.live) setTileMsg(c, `${displayName(c)} está online, mas não está transmitindo agora. A tela aparece sozinha quando começar.`)
    else setTileMsg(c, `Conectando na tela de ${displayName(c)}…`)
    sendHello(c)
  }
  focusKey = conns.size > 1 || (host.stream && S.selfPreview) ? pin : null
  showView('stage')
  renderAll()
}

function stopWatching (c, silent = false, keepConn = false) {
  if (!c.watching) return
  c.watching = false
  if (!silent) sendHello(c)
  else if (c.hostPeerId) sendHello(c)
  attach(c, null)
  clearTimeout(c.waitTimer)
  if (c.pop) { try { c.pop.w.close() } catch {} c.pop = null }
  c.tile?.root.remove(); c.tile = null
  if (focusKey === c.pin) focusKey = null
  if (!keepConn && !friendOf(c.pin)) disconnect(c)
  if (!watchingCount() && !(host.stream && S.selfPreview)) showView('home')
  renderAll()
}
const watchingCount = () => [...conns.values()].filter(c => c.watching).length

// ----- áudio (volume até 200% e "silenciar tudo") -----
function ensureAudio () {
  const first = !ctx
  ctx = audioCtx(); master = masterGain()
  if (first) master.gain.value = S.muteAll ? 0 : 1
}
function setMuteAll (on) {
  S.muteAll = on; saveSettings()
  if (master) master.gain.value = on ? 0 : 1
  $('#muteAllBtn').classList.toggle('muted', on)
  $('#muteAllBtn').title = on ? 'Ativar o som das telas' : 'Silenciar todas as telas'
}
const volOf = pin => store.get('vol:' + pin, 100)
function applyVolume (c) {
  if (!c.audio) return
  const muted = store.get('mute:' + c.pin, false)
  c.audio.gain.gain.value = muted ? 0 : volOf(c.pin) / 100
}

function attach (c, stream) {
  if (c.audio) { try { c.audio.src.disconnect(); c.audio.gain.disconnect() } catch {} c.audio = null; holdAudio(-1) }
  clearInterval(c.statsTimer)
  c.stream = stream
  if (c.pop) setPopStream(c)
  if (!c.tile) return
  const v = c.tile.video
  if (!stream) {
    v.srcObject = null
    c.tile.root.classList.remove('playing')
    c.tile.stats.textContent = ''
    renderTile(c)
    return
  }
  v.srcObject = stream
  if (!document.hidden && !$('#stageView').classList.contains('hidden')) v.play().catch(() => {})
  c.tile.root.classList.add('playing')
  if (stream.getAudioTracks().length) {
    ensureAudio()
    try {
      const src = ctx.createMediaStreamSource(stream)
      const gain = ctx.createGain()
      src.connect(gain).connect(master)
      c.audio = { src, gain }
      holdAudio(+1)
      applyVolume(c)
    } catch (e) { console.warn('audio', e) }
  }
  stream.addEventListener('removetrack', () => { if (c.stream === stream && !stream.getVideoTracks().length) attach(c, null) })
  c._prevBytes = 0
  c.statsTimer = setInterval(() => updateTileStats(c), 1000)
  watchVideoHealth(c, stream)
  renderTile(c)
}

// Se o vídeo não decodifica (tela preta com som), pede pro anfitrião trocar o codec.
// Se decodifica mas está tudo preto, avisa o anfitrião (provável captura preta lá).
async function watchVideoHealth (c, stream) {
  let fixes = 0; let blackTicks = 0; let lastDecoded = -1; let stuck = 0
  // 1ª tentativa: outro codec. Depois: pedir qualidade menor (até 3 vezes).
  const fix = why => {
    fixes++
    setTileMsg(c, 'Ajustando o vídeo pro seu PC…')
    const t = fixes === 1 ? 'fallback' : 'lower'
    console.info('[telinha] vídeo com problema (' + why + '), pedindo', t)
    c.act.send({ t }, { target: c.hostPeerId }).catch(() => {})
  }
  for (let i = 0; i < 40; i++) {
    await sleep(2500)
    if (c.stream !== stream || !c.watching || !c.tile) return
    if (document.hidden || $('#stageView').classList.contains('hidden')) { stuck = 0; blackTicks = 0; continue } // fora de vista: não avalia
    const pc = c.hostPeerId && c.room.getPeers()[c.hostPeerId]?.connection
    const vt = stream.getVideoTracks()[0]
    if (!pc || !vt) continue
    let inb = null
    try { (await pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'video' && (s.trackIdentifier === vt.id || !inb)) inb = s }) } catch {}
    if (!inb) continue
    const decoded = inb.framesDecoded || 0
    const receiving = (inb.bytesReceived || 0) > 50000
    stuck = receiving && decoded === lastDecoded ? stuck + 1 : (receiving && decoded === 0 ? stuck + 1 : 0)
    lastDecoded = decoded
    if (stuck >= 2 && fixes < 4) { stuck = 0; fix('não decodifica'); continue }
    blackTicks = isBlackFrame(c.tile.video) ? blackTicks + 1 : 0
    if (blackTicks === 3 && fixes < 4) { blackTicks = 0; fix('imagem preta'); if (fixes >= 3) c.act.send({ t: 'black' }, { target: c.hostPeerId }).catch(() => {}) }
  }
}

async function updateTileStats (c) {
  if (!c.tile) return
  if (!c.showStats) { c.tile.stats.textContent = ''; return }
  const pc = c.hostPeerId && c.room.getPeers()[c.hostPeerId]?.connection
  const vt = c.stream?.getVideoTracks()[0]
  if (!pc || !vt) return
  let rep; try { rep = await pc.getStats() } catch { return }
  let inb = null; let pair = null; const cands = {}; const codecs = {}
  rep.forEach(s => {
    if (s.type === 'inbound-rtp' && s.kind === 'video' && (s.trackIdentifier === vt.id || !inb)) inb = s
    if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pair = s
    if (s.type === 'local-candidate' || s.type === 'remote-candidate') cands[s.id] = s
    if (s.type === 'codec') codecs[s.id] = s
  })
  if (!inb) return
  let mbps = 0
  if (c._prevBytes && inb.timestamp > c._prevTs) mbps = (inb.bytesReceived - c._prevBytes) * 8 / ((inb.timestamp - c._prevTs) / 1000) / 1e6
  c._prevBytes = inb.bytesReceived; c._prevTs = inb.timestamp
  const relay = pair && (cands[pair.localCandidateId]?.candidateType === 'relay' || cands[pair.remoteCandidateId]?.candidateType === 'relay')
  c.tile.stats.textContent = [
    inb.frameWidth ? `${inb.frameWidth}×${inb.frameHeight}` : '',
    inb.framesPerSecond ? `${Math.round(inb.framesPerSecond)} fps` : (inb.bytesReceived > 50000 && !inb.framesDecoded ? 'sem decodificar' : ''),
    codecs[inb.codecId]?.mimeType?.split('/')[1] || '',
    mbps ? `${mbps.toFixed(1)} Mbps` : '',
    pair?.currentRoundTripTime != null ? `${Math.round(pair.currentRoundTripTime * 1000)} ms` : '',
    relay ? 'via TURN' : 'direto'
  ].filter(Boolean).join(' · ')
}

// ----- pop-out (janela separada, pode ficar sempre no topo) -----
function popout (c) {
  if (c.pop && !c.pop.w.closed) { c.pop.w.focus(); return }
  const name = 'pop-' + c.pin
  const w = window.open('', name, 'width=720,height=430')
  if (!w) return
  const doc = w.document
  doc.title = `${displayName(c)} — DaTela`
  doc.body.style.cssText = 'margin:0;background:#000;overflow:hidden;font:13px system-ui,Segoe UI,sans-serif'
  const video = doc.createElement('video')
  video.autoplay = true; video.muted = true; video.playsInline = true
  video.style.cssText = 'width:100vw;height:100vh;object-fit:contain;display:block'
  const bar = doc.createElement('div')
  bar.style.cssText = 'position:fixed;top:8px;right:8px;display:flex;gap:6px;opacity:0;transition:opacity .15s'
  const mkBtn = (txt, title) => { const b = doc.createElement('button'); b.textContent = txt; b.title = title; b.style.cssText = 'background:rgba(0,0,0,.65);color:#fff;border:0;border-radius:6px;padding:6px 10px;cursor:pointer;font:inherit'; return b }
  const pin = mkBtn('📌 Fixar no topo', 'Manter esta janela por cima de tudo')
  let onTop = false
  pin.onclick = async () => { onTop = D ? await D.popoutOnTop(name, !onTop) : false; pin.textContent = onTop ? '📌 Fixada' : '📌 Fixar no topo' }
  if (D) bar.append(pin)
  doc.body.append(video, bar)
  doc.addEventListener('mousemove', () => { bar.style.opacity = '1'; clearTimeout(w._t); w._t = setTimeout(() => { bar.style.opacity = '0' }, 1800) })
  video.addEventListener('dblclick', () => { if (doc.fullscreenElement) doc.exitFullscreen(); else doc.documentElement.requestFullscreen() })
  c.pop = { w, name, video }
  setPopStream(c)
  updateRecvAll()
  w.addEventListener('pagehide', () => { if (c.pop?.w === w) { c.pop = null; renderTile(c); updateRecvAll() } })
  renderTile(c)
}
function setPopStream (c) {
  if (!c.pop || c.pop.w.closed) return
  c.pop.video.srcObject = c.stream
  c.pop.video.play().catch(() => {})
}

// =====================================================================
//  INTERFACE
// =====================================================================
function showView (v) {
  $('#home').classList.toggle('hidden', v !== 'home')
  $('#stageView').classList.toggle('hidden', v !== 'stage')
  $('#tabHome').classList.toggle('active', v === 'home')
  $('#tabStage').classList.toggle('active', v === 'stage')
  if (v === 'stage') layoutStage()
  else { renderHome(); setTilesPlaying(false) } // telas fora de vista não precisam ser desenhadas
  updateRecvAll()
}
function setTilesPlaying (on) {
  const vids = [...conns.values()].filter(c => c.tile).map(c => c.tile.video)
  if (selfTile) vids.push(selfTile.video)
  for (const v of vids) { if (!v.srcObject) continue; if (on) v.paused && v.play().catch(() => {}); else v.pause() }
}

let renderQueued = false
function renderAll () {
  if (renderQueued) return
  renderQueued = true
  requestAnimationFrame(() => { renderQueued = false; renderAllNow() })
}
function renderAllNow () {
  renderMe(); renderFriends(); renderHome(); renderLiveBar(); layoutStage()
  for (const c of conns.values()) if (c.tile) renderTile(c)
}

function renderMe () {
  const av = $('#meAvatar')
  av.textContent = (me.name[0] || '?').toUpperCase(); av.style.background = me.color
  $('#meName').textContent = me.name
  $('#mePin').textContent = 'PIN ' + me.pin
  $('#bigPin').textContent = me.pin
  $('#goLiveBtn').classList.toggle('live', !!host.stream)
  $('#goLiveBtn').title = host.stream ? 'Parar transmissão' : 'Transmitir tela'
  $('#homeGoLive').textContent = host.stream ? 'Parar transmissão' : 'Transmitir tela'
}

function connStatus (c) {
  if (!c || !c.online) return 'offline'
  return c.info?.live ? 'live' : 'online'
}

function renderFriends () {
  const list = $('#friendList')
  list.textContent = ''
  const order = { live: 0, online: 1, offline: 2 }
  const items = friends.map(f => ({ f, c: conns.get(f.pin) }))
    .sort((a, b) => (order[connStatus(a.c)] - order[connStatus(b.c)]) || displayNameF(a).localeCompare(displayNameF(b)))
  const online = items.filter(x => connStatus(x.c) !== 'offline')
  const offline = items.filter(x => connStatus(x.c) === 'offline')
  if (!friends.length) {
    list.append(h('div', { class: 'note', style: 'padding:10px 8px' }, 'Nenhum amigo ainda. Clique em ＋ e digite o PIN de alguém.'))
  }
  if (online.length) list.append(h('div', { class: 'list-label', text: `Online — ${online.length}` }))
  online.forEach(x => list.append(friendRow(x.f.pin, x.c, false)))
  if (offline.length) list.append(h('div', { class: 'list-label', text: `Offline — ${offline.length}` }))
  offline.forEach(x => list.append(friendRow(x.f.pin, x.c, false)))
  const temps = [...conns.values()].filter(c => !friendOf(c.pin))
  if (temps.length) {
    list.append(h('div', { class: 'list-label', text: 'Outros PINs' }))
    temps.forEach(c => list.append(friendRow(c.pin, c, true)))
  }
  const n = watchingCount() + (host.stream && S.selfPreview ? 1 : 0)
  $('#stageCount').textContent = String(n)
  $('#stageCount').classList.toggle('hidden', !n)
}
function displayNameF ({ f, c }) { return (f.nick || c?.info?.name || f.name || f.pin).toLowerCase() }

function friendRow (pin, c, temp) {
  const f = friendOf(pin)
  const status = connStatus(c)
  const name = f?.nick || c?.info?.name || f?.name || 'PIN ' + pin
  const color = c?.info?.color || f?.color || '#555'
  let sub = status === 'offline' ? 'Offline' : 'Online'
  if (status === 'live') sub = 'Ao vivo' + (c.info.title ? ' · ' + c.info.title : '')
  if (c?.watching && status !== 'live') sub = status === 'offline' ? 'Aguardando…' : 'Online · aguardando transmissão'
  const row = h('div', { class: `friend ${status}${c?.watching ? ' watching' : ''}${temp ? ' temp' : ''}`, title: `PIN ${pin}` },
    avatar(name, color, '', status),
    h('div', { class: 'f-info' }, h('div', { class: 'f-name ellipsis', text: name }), h('div', { class: 'f-sub ellipsis', text: sub }))
  )
  if (status === 'live' || c?.watching) {
    row.append(h('button', {
      class: 'f-watch', text: c?.watching ? 'Assistindo' : 'Assistir',
      onclick: e => { e.stopPropagation(); if (c?.watching) { focusKey = pin; showView('stage'); layoutStage() } else watch(pin) }
    }))
  }
  if (temp) row.append(h('button', { class: 'f-add', text: '+ Amigo', title: 'Adicionar aos amigos', onclick: e => { e.stopPropagation(); addFriend(pin, c?.info?.name, c?.info?.color) } }))
  row.addEventListener('click', () => { if (c?.watching) { focusKey = pin; showView('stage'); layoutStage() } else if (status === 'live') watch(pin) })
  row.addEventListener('dblclick', () => watch(pin))
  row.addEventListener('contextmenu', e => {
    e.preventDefault()
    const items = []
    if (c?.watching) items.push({ label: 'Parar de assistir', run: () => stopWatching(c) })
    else items.push({ label: status === 'live' ? 'Assistir transmissão' : 'Assistir quando entrar ao vivo', run: () => watch(pin) })
    if (c?.watching && c.stream) items.push({ label: 'Abrir em janela separada', run: () => popout(c) })
    items.push('-')
    if (f) items.push({ label: 'Renomear (apelido)', run: async () => { const v = await ask({ title: 'Apelido', text: `Como você quer chamar ${name}? Deixe vazio pra usar o nome que a pessoa escolheu.`, input: f.nick || '' }); if (v !== null) { f.nick = v.trim().slice(0, 24); saveFriends(); renderAll() } } })
    else items.push({ label: 'Adicionar aos amigos', run: () => addFriend(pin, c?.info?.name, c?.info?.color) })
    items.push({ label: 'Copiar PIN', run: () => copyText(pin, 'PIN copiado') })
    if (f) items.push('-', { label: 'Remover amigo', danger: true, run: async () => { if (await ask({ title: 'Remover amigo', text: `Remover ${name} da sua lista?`, ok: 'Remover' }) !== null) removeFriend(pin) } })
    showCtx(e.clientX, e.clientY, items)
  })
  return row
}

function renderHome () {
  if ($('#home').classList.contains('hidden')) return
  const wrap = $('#liveCards')
  wrap.textContent = ''
  const live = [...conns.values()].filter(c => c.online && c.info?.live)
  $('#nobodyLive').classList.toggle('hidden', live.length > 0)
  for (const c of live) {
    const thumb = h('div', { class: 'lc-thumb', style: c.thumbUrl ? `background-image:url("${c.thumbUrl}")` : '' },
      c.thumbUrl ? null : 'Prévia em instantes…',
      h('span', { class: 'live-pill', text: 'AO VIVO' }),
      c.info.viewers.length ? h('span', { class: 'lc-viewers', text: `👁 ${c.info.viewers.length}` }) : null,
      h('div', { class: 'lc-play' }, h('span', { text: c.watching ? 'Abrir' : 'Assistir' })))
    wrap.append(h('div', { class: 'live-card', onclick: () => watch(c.pin) }, thumb,
      h('div', { class: 'lc-info' }, avatar(displayName(c), c.info.color),
        h('div', { class: 'ellipsis' }, h('div', { class: 'lc-name ellipsis', text: displayName(c) }), h('div', { class: 'lc-title ellipsis', text: [c.info.title, c.info.quality].filter(Boolean).join(' · ') })))))
  }
}

function renderLiveBar () {
  const live = !!host.stream
  $('#liveBar').classList.toggle('hidden', !live)
  if (!live) return
  $('#lbTitle').textContent = host.title
  const wrap = $('#lbViewers')
  wrap.textContent = ''
  const viewers = [...host.guests.entries()].filter(([, g]) => g.watching)
  if (!viewers.length) wrap.append(h('span', { text: 'Ninguém assistindo ainda' }))
  for (const [peerId, g] of viewers) {
    const el = h('span', { class: 'viewer', title: 'Botão direito: remover' }, avatar(g.name, g.color, 'xs'), g.name)
    el.addEventListener('contextmenu', e => { e.preventDefault(); showCtx(e.clientX, e.clientY, [{ label: `Parar de enviar pra ${g.name}`, danger: true, run: () => kick(peerId) }]) })
    wrap.append(el)
  }
  if (!$('#lbStats').textContent) $('#lbStats').textContent = host.quality
}

// ----- tiles -----
function createTile (c) {
  if (c.tile) return c.tile
  const root = $('#tileTpl').content.firstElementChild.cloneNode(true)
  const q = s => root.querySelector(s)
  const t = { root, video: q('video'), name: q('.t-name'), title: q('.t-title'), viewers: q('.t-viewers'), stats: q('.t-stats'), msg: q('.t-msg'), live: q('.live-pill'), av: q('.avatar'), popped: q('.t-popped'), vol: q('.vol'), volLabel: q('.vol-label'), mute: q('.b-mute') }
  c.tile = t
  t.vol.value = volOf(c.pin)
  q('.b-close').onclick = () => stopWatching(c)
  q('.b-focus').onclick = () => { focusKey = focusKey === c.pin ? null : c.pin; layoutStage() }
  q('.b-fs').onclick = () => fullscreen(root)
  q('.b-pop').onclick = () => popout(c)
  q('.b-stats').onclick = () => { c.showStats = !c.showStats; if (!c.showStats) t.stats.textContent = '' }
  t.video.ondblclick = () => fullscreen(root)
  t.video.onclick = () => { if (focusKey !== c.pin && watchingCount() > 1) { focusKey = c.pin; layoutStage() } }
  t.vol.oninput = () => {
    store.set('vol:' + c.pin, +t.vol.value)
    if (+t.vol.value > 0) store.set('mute:' + c.pin, false)
    applyVolume(c); renderTile(c)
  }
  t.mute.onclick = () => { store.set('mute:' + c.pin, !store.get('mute:' + c.pin, false)); applyVolume(c); renderTile(c) }
  $('#stage').append(root)
  renderTile(c)
  return t
}

function renderTile (c) {
  const t = c.tile
  if (!t) return
  const name = displayName(c)
  t.name.textContent = name
  t.av.textContent = (name[0] || '?').toUpperCase()
  t.av.style.background = c.info?.color || '#555'
  t.title.textContent = c.info?.title || ''
  t.live.classList.toggle('hidden', !(c.stream && c.info?.live))
  const nv = c.info?.viewers?.length || 0
  t.viewers.textContent = `👁 ${nv}`
  t.viewers.classList.toggle('hidden', !c.stream || !nv)
  t.viewers.title = (c.info?.viewers || []).map(v => v.name).join(', ')
  const muted = store.get('mute:' + c.pin, false)
  const vol = volOf(c.pin)
  t.mute.textContent = muted || vol === 0 ? '🔇' : '🔊'
  t.volLabel.textContent = muted ? 'mudo' : vol + '%'
  t.popped.classList.toggle('hidden', !c.pop)
}

function setTileMsg (c, text) {
  if (!c.tile) return
  c.tile.msg.textContent = text
}

let selfTile = null
function ensureSelfTile () {
  const want = !!host.stream && S.selfPreview
  if (!want) { selfTile?.root.remove(); selfTile = null; if (focusKey === 'self') focusKey = null; return }
  if (!selfTile) {
    const root = $('#tileTpl').content.firstElementChild.cloneNode(true)
    root.classList.add('self', 'playing')
    const q = s => root.querySelector(s)
    selfTile = { root, video: q('video') }
    q('.t-name').textContent = 'Você'
    q('.avatar').textContent = (me.name[0] || '?').toUpperCase()
    q('.avatar').style.background = me.color
    q('.live-pill').classList.remove('hidden')
    q('.b-close').title = 'Parar transmissão'
    q('.b-close').onclick = () => stopShare()
    q('.b-focus').onclick = () => { focusKey = focusKey === 'self' ? null : 'self'; layoutStage() }
    q('.b-fs').onclick = () => fullscreen(root)
    selfTile.video.ondblclick = () => fullscreen(root)
    $('#stage').prepend(root)
  }
  if (selfTile.video.srcObject !== host.stream) { selfTile.video.srcObject = host.stream; selfTile.video.play().catch(() => {}) }
  const q = s => selfTile.root.querySelector(s)
  q('.t-title').textContent = host.title
  const nv = [...host.guests.values()].filter(g => g.watching).length
  q('.t-viewers').textContent = `👁 ${nv}`
  q('.t-viewers').classList.toggle('hidden', !nv)
}

function fullscreen (node) {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else node.requestFullscreen?.().catch(() => {})
}

function layoutStage () {
  ensureSelfTile()
  const stage = $('#stage'); const strip = $('#strip')
  const tiles = []
  if (selfTile) tiles.push({ key: 'self', root: selfTile.root, video: selfTile.video })
  for (const c of conns.values()) if (c.tile) tiles.push({ key: c.pin, root: c.tile.root, video: c.tile.video })
  if (focusKey && !tiles.some(t => t.key === focusKey)) focusKey = null
  const focusMode = focusKey && tiles.length > 1
  stage.classList.toggle('focus-mode', !!focusMode)
  strip.classList.toggle('hidden', !focusMode)
  for (const t of tiles) {
    const target = focusMode && t.key !== focusKey ? strip : stage
    if (t.root.parentNode !== target) target.append(t.root)
    t.root.classList.toggle('focused', !!focusMode && t.key === focusKey)
  }
  stage.dataset.count = String(focusMode ? 1 : Math.min(tiles.length, 6))
  if (!$('#stageView').classList.contains('hidden') && !document.hidden) setTilesPlaying(true)
  updateRecvAll()
  if (!tiles.length && !$('#stageView').classList.contains('hidden')) showView('home')
}

// ----- menu de contexto e diálogo -----
function showCtx (x, y, items) {
  const m = $('#ctxMenu')
  m.textContent = ''
  for (const it of items) {
    if (it === '-') { m.append(h('hr')); continue }
    m.append(h('button', { class: it.danger ? 'danger' : '', text: it.label, onclick: () => { hideCtx(); it.run() } }))
  }
  m.classList.remove('hidden')
  const r = m.getBoundingClientRect()
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px'
}
const hideCtx = () => $('#ctxMenu').classList.add('hidden')

function ask ({ title, text = '', input = null, ok = 'OK' }) {
  const dlg = $('#askModal')
  $('#askTitle').textContent = title
  $('#askText').textContent = text
  $('#askOk').textContent = ok
  const inp = $('#askInput')
  inp.classList.toggle('hidden', input === null)
  inp.value = input ?? ''
  dlg.returnValue = ''
  dlg.showModal()
  if (input !== null) { inp.focus(); inp.select() }
  return new Promise(res => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok' ? inp.value : null), { once: true }))
}

async function copyText (text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg) } catch { toast(text) }
}

// ----- amigos -----
function addFriend (pin, name, color) {
  pin = String(pin).trim()
  if (!isPin(pin)) { toast('O PIN tem 4 números.', { kind: 'warn' }); return false }
  if (pin === me.pin) { toast('Esse é o seu próprio PIN 😄', { kind: 'warn' }); return false }
  if (friendOf(pin)) { toast('Essa pessoa já está na sua lista.'); return false }
  friends.push({ pin, nick: '', name: name ? cleanName(name) : '', color: color ? cleanColor(color) : '' })
  saveFriends()
  connect(pin)
  toast(`PIN ${pin} adicionado. Aparece como online assim que a pessoa estiver com o DaTela aberto.`)
  renderAll()
  return true
}
function removeFriend (pin) {
  friends = friends.filter(f => f.pin !== pin); saveFriends()
  const c = conns.get(pin)
  if (c && !c.watching) disconnect(c)
  renderAll()
}

// =====================================================================
//  MODAL "TRANSMITIR TELA"
// =====================================================================
let pickerTab = 'window'; let pickedSource = null; let sourceTimer = null

function setSeg (seg, value) { $$(`#${seg} button`).forEach(b => b.classList.toggle('active', b.dataset.v === String(value))) }
function renderGoLiveSettings () {
  setSeg('resSeg', S.res); setSeg('fpsSeg', S.fps); setSeg('prioSeg', S.prio)
  $('#audioCheck').checked = S.audio
  $('#audioLabel').textContent = D && pickerTab === 'window' && canAppAudio() ? 'Transmitir só o som deste aplicativo' : 'Transmitir o som do PC'
  const watchers = [...host.guests.values()].filter(g => g.watching).length
  const per = currentKbps() / 1000
  $('#upEstimate').textContent = `Usa até ~${per.toFixed(1)} Mbps de upload por pessoa assistindo` + (watchers > 1 ? ` (${watchers} agora ≈ ${(per * watchers).toFixed(0)} Mbps)` : '')
  $('#goLiveConfirm').textContent = host.stream ? 'Trocar' : 'Ao vivo'
  $('#goLiveConfirm').disabled = !!D && !pickedSource
}

async function openGoLive () {
  pickedSource = null
  $('#sourcePicker').classList.toggle('hidden', !D)
  $('#webPickerNote').classList.toggle('hidden', !!D)
  renderGoLiveSettings()
  $('#goLiveModal').showModal()
  if (D) {
    await refreshSources()
    clearInterval(sourceTimer)
    sourceTimer = setInterval(refreshSources, 3000)
  }
}
function closeGoLive () { clearInterval(sourceTimer); if ($('#goLiveModal').open) $('#goLiveModal').close() }

async function refreshSources () {
  if (!D || !$('#goLiveModal').open) return
  let list = []
  try { list = await D.getSources() } catch {}
  const grid = $('#sourceGrid')
  const shown = list.filter(s => pickerTab === 'screen' ? s.isScreen : !s.isScreen)
  if (pickedSource && !list.some(s => s.id === pickedSource.id)) pickedSource = null
  if (!pickedSource && shown.length === 1 && pickerTab === 'screen') pickedSource = shown[0]
  grid.textContent = ''
  if (!shown.length) grid.append(h('div', { class: 'source-empty', text: pickerTab === 'screen' ? 'Nenhuma tela encontrada.' : 'Nenhum aplicativo aberto.' }))
  for (const s of shown) {
    grid.append(h('div', {
      class: 'source' + (pickedSource?.id === s.id ? ' selected' : ''),
      onclick: () => { pickedSource = s; refreshSourcesSelection() },
      ondblclick: () => { pickedSource = s; confirmGoLive() },
      'data-id': s.id
    },
    h('div', { class: 's-thumb', style: s.thumbnail ? `background-image:url("${s.thumbnail}")` : '' }),
    h('div', { class: 's-name' }, s.icon ? h('img', { src: s.icon }) : null, h('span', { class: 'ellipsis', text: s.name }))))
  }
  renderGoLiveSettings()
}
function refreshSourcesSelection () {
  $$('#sourceGrid .source').forEach(el => el.classList.toggle('selected', el.dataset.id === pickedSource?.id))
  renderGoLiveSettings()
}

async function confirmGoLive () {
  if (D && !pickedSource) return
  const src = pickedSource
  closeGoLive()
  const ok = await startShare(src)
  if (ok && S.selfPreview && !watchingCount()) showView('stage')
}

async function quickToggleStream () {
  if (host.stream) { stopShare(); return }
  if (D && host.lastSource) {
    const list = await D.getSources().catch(() => [])
    const same = list.find(s => s.id === host.lastSource.id) || list.find(s => !s.isScreen && s.name === host.lastSource.name)
    if (same) { await startShare(same); return }
  }
  D?.showWindow()
  openGoLive()
}

// =====================================================================
//  CONFIGURAÇÕES
// =====================================================================
function openSettings (pane = 'account') {
  $('#setName').value = me.name
  $('#setPin').textContent = me.pin
  $('#colorPick').textContent = ''
  for (const col of COLORS) {
    $('#colorPick').append(h('button', { class: col === me.color ? 'active' : '', style: `background:${col}`, onclick: () => { me.color = col; store.set('color', col); openSettings('account'); announceMe() } }))
  }
  $('#setCodec').value = S.codec
  $('#setRecvMax').value = S.recvMax
  $('#setSelfPreview').checked = S.selfPreview
  $('#setNotifLive').checked = S.notifLive
  $('#setNotifViewer').checked = S.notifViewer
  $('#setNotifAdded').checked = S.notifAdded
  $('#setSounds').checked = S.sounds
  $('#keyStream').value = prettyKey(S.keyStream)
  $('#keyMute').value = prettyKey(S.keyMute)
  $('#setAutostart').checked = S.autostart
  $('#setTray').checked = S.tray
  $('#turnUrls').value = S.turn.urls || ''
  $('#turnUser').value = S.turn.username || ''
  $('#turnPass').value = S.turn.credential || ''
  $('#relayUrls').value = S.relays || ''
  $('#setOffline').checked = S.offline
  $('#relayUrls').placeholder = DEFAULT_RELAYS.join('\n')
  renderRelayList()
  showPane(pane)
  if (!$('#settingsModal').open) $('#settingsModal').showModal()
}
function showPane (p) {
  $$('.set-nav button').forEach(b => b.classList.toggle('active', b.dataset.pane === p))
  $$('.set-body section').forEach(s => s.classList.toggle('hidden', s.dataset.pane !== p))
}
const announceMe = () => {
  renderAll()
  broadcastState()
  for (const c of conns.values()) if (c.hostPeerId) sendHello(c, c.hostPeerId)
}

// atalhos: gravação no formato do Electron (Accelerator)
function prettyKey (acc) { return acc ? acc.replace('CommandOrControl', 'Ctrl').split('+').join(' + ') : '(nenhum)' }
function eventToAccel (e) {
  const k = e.key
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null
  const map = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc', Enter: 'Return', '+': 'Plus' }
  let key = map[k] || (k.length === 1 ? k.toUpperCase() : k)
  if (/^F\d{1,2}$/.test(k)) key = k
  if (e.code && /^Digit\d$/.test(e.code)) key = e.code.slice(5)
  if (e.code && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3)
  const mods = []
  if (e.ctrlKey) mods.push('CommandOrControl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (!mods.length && !/^F\d{1,2}$/.test(key)) return null
  return [...mods, key].join('+')
}
async function applyShortcuts () {
  if (!D) return
  const res = await D.setShortcuts({ stream: S.keyStream, mute: S.keyMute })
  const bad = Object.entries(res || {}).filter(([, ok]) => !ok).map(([n]) => n === 'stream' ? 'transmitir' : 'silenciar')
  $('#keyWarn').textContent = bad.length ? `O atalho de ${bad.join(' e ')} já está sendo usado por outro programa. Escolha outra combinação.` : ''
  $('#keyWarn').classList.toggle('hidden', !bad.length)
}
function bindKeyInput (sel, field) {
  const inp = $(sel)
  inp.addEventListener('focus', () => { inp.classList.add('recording'); inp.value = 'Aperte as teclas…' })
  inp.addEventListener('blur', () => { inp.classList.remove('recording'); inp.value = prettyKey(S[field]) })
  inp.addEventListener('keydown', e => {
    e.preventDefault()
    if (e.key === 'Backspace' || e.key === 'Delete') { S[field] = ''; saveSettings(); applyShortcuts(); inp.blur(); return }
    if (e.key === 'Escape') { inp.blur(); return }
    const acc = eventToAccel(e)
    if (!acc) return
    S[field] = acc; saveSettings(); applyShortcuts(); inp.blur()
  })
}

// =====================================================================
//  INICIALIZAÇÃO
// =====================================================================
function bindUI () {
  if (!D) document.body.classList.add('web')

  $('#tabHome').onclick = () => showView('home')
  $('#tabStage').onclick = () => {
    if (!watchingCount() && !(host.stream && S.selfPreview)) { toast('Nenhuma tela aberta. Clique em quem está ao vivo pra assistir.'); return }
    showView('stage')
  }
  $('#addFriendBtn').onclick = () => { $('#addFriendForm').classList.toggle('hidden'); $('#addFriendPin').focus() }
  const pinField = (inp, onFull) => inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); if (onFull && inp.value.length === 4) onFull() })
  pinField($('#addFriendPin')); pinField($('#homeAddPin'))
  pinField($('#quickPin'), () => { watch($('#quickPin').value); $('#quickPin').value = ''; $('#quickPin').blur() })
  $('#addFriendForm').onsubmit = e => { e.preventDefault(); if (addFriend($('#addFriendPin').value)) { $('#addFriendPin').value = ''; $('#addFriendForm').classList.add('hidden') } }
  $('#homeAddForm').onsubmit = e => { e.preventDefault(); if (addFriend($('#homeAddPin').value)) $('#homeAddPin').value = '' }
  $('#quickWatch').onsubmit = e => { e.preventDefault(); watch($('#quickPin').value); $('#quickPin').value = '' }

  $('#mePin').onclick = () => copyText(me.pin, 'PIN copiado!')
  $('#copyPinBtn').onclick = () => copyText(me.pin, 'PIN copiado!')
  $('#goLiveBtn').onclick = () => host.stream ? stopShare() : openGoLive()
  $('#homeGoLive').onclick = () => host.stream ? stopShare() : openGoLive()
  $('#lbSwitch').onclick = () => openGoLive()
  $('#lbStop').onclick = () => stopShare()
  $('#muteAllBtn').onclick = () => setMuteAll(!S.muteAll)
  $('#settingsBtn').onclick = () => openSettings()

  // Go Live
  $$('#goLiveModal .close-modal').forEach(b => { b.onclick = closeGoLive })
  $('#goLiveModal').addEventListener('close', () => clearInterval(sourceTimer))
  $$('#goLiveModal .tabs-seg button').forEach(b => {
    b.onclick = () => { pickerTab = b.dataset.tab; $$('#goLiveModal .tabs-seg button').forEach(x => x.classList.toggle('active', x === b)); refreshSources() }
  })
  const segBind = (id, field, conv = v => v) => $$(`#${id} button`).forEach(b => {
    b.onclick = () => { S[field] = conv(b.dataset.v); saveSettings(); renderGoLiveSettings(); if (host.stream && field === 'prio') liveRetune() }
  })
  segBind('resSeg', 'res'); segBind('fpsSeg', 'fps', Number); segBind('prioSeg', 'prio')
  $('#audioCheck').onchange = () => { S.audio = $('#audioCheck').checked; saveSettings() }
  $('#goLiveConfirm').onclick = confirmGoLive

  // Configurações
  $$('.set-nav button').forEach(b => { b.onclick = () => showPane(b.dataset.pane) })
  $$('#settingsModal .close-modal').forEach(b => { b.onclick = () => $('#settingsModal').close() })
  $('#setName').addEventListener('input', debounce(() => { me.name = cleanName($('#setName').value); store.set('name', me.name); announceMe() }, 500))
  $('#setCopyPin').onclick = () => copyText(me.pin, 'PIN copiado!')
  $('#setNewPin').onclick = async () => {
    if (await ask({ title: 'Gerar novo PIN?', text: 'Quem tem seu PIN atual deixa de te ver e vai precisar te adicionar de novo com o PIN novo.', ok: 'Gerar novo' }) === null) return
    changePin(); openSettings('account'); toast('Seu PIN novo: ' + me.pin)
  }
  const chk = (id, field, after) => { $(id).onchange = () => { S[field] = $(id).checked; saveSettings(); after?.() } }
  chk('#setSelfPreview', 'selfPreview', () => layoutStage())
  chk('#setNotifLive', 'notifLive'); chk('#setNotifViewer', 'notifViewer'); chk('#setNotifAdded', 'notifAdded')
  chk('#setSounds', 'sounds', () => sounds.setEnabled(S.sounds))
  chk('#setTray', 'tray', () => D?.setPrefs({ minimizeToTray: S.tray }))
  chk('#setAutostart', 'autostart', async () => { if (D) { const ok = await D.setAutostart(S.autostart); if (S.autostart && !ok) toast('Isso só funciona na versão instalada do DaTela.', { kind: 'warn' }) } })
  $('#setCodec').onchange = () => { S.codec = $('#setCodec').value; saveSettings(); if (host.stream) toast('O codec novo vale a partir da próxima vez que alguém começar a assistir.') }
  $('#setRecvMax').onchange = () => { S.recvMax = $('#setRecvMax').value; saveSettings(); updateRecvAll() }
  $('#testSound').onclick = () => { sounds.play('live'); setTimeout(() => sounds.play('join'), 700); setTimeout(() => sounds.play('leave'), 1300) }
  bindKeyInput('#keyStream', 'keyStream'); bindKeyInput('#keyMute', 'keyMute')
  $('#setOffline').onchange = () => {
    S.offline = $('#setOffline').checked; saveSettings()
    if (S.offline) { stopShare(); for (const c of [...conns.values()]) disconnect(c); closeHostRoom(); toast('Modo offline: o DaTela não conecta em ninguém.') } else { netStartedAt = Date.now(); reconnectAll() }
    setNet(); renderAll()
  }
  $('#copyDiag').onclick = () => copyText(diagnostics(), 'Diagnóstico copiado — cole na conversa pra analisar')
  $('#saveRelays').onclick = () => {
    S.relays = $('#relayUrls').value.trim(); saveSettings()
    toast('Salvo. Reconectando…'); netStartedAt = Date.now(); reconnectAll()
  }
  $('#net').onclick = () => openSettings('net')
  $('#saveTurn').onclick = () => {
    S.turn = { urls: $('#turnUrls').value.trim(), username: $('#turnUser').value.trim(), credential: $('#turnPass').value.trim() }
    saveSettings()
    toast('Salvo. Reconectando…')
    reconnectAll()
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setTilesPlaying(false)
    else { renderAll(); if (!$('#stageView').classList.contains('hidden')) setTilesPlaying(true) }
    updateRecvAll()
  })
  document.addEventListener('fullscreenchange', updateRecvAll)
  window.addEventListener('resize', updateRecvAll)
  document.addEventListener('click', e => { if (!e.target.closest('#ctxMenu')) hideCtx() })
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hideCtx() })
  window.addEventListener('blur', hideCtx)
  window.addEventListener('pagehide', () => { for (const c of conns.values()) if (c.watching && c.hostPeerId) { c.watching = false; sendHello(c, c.hostPeerId) } })

  if (D) {
    D.onTrayAction(a => { if (a === 'stop') stopShare(); else if (a === 'golive') openGoLive(); else if (a === 'muteAll') setMuteAll(!S.muteAll) })
    D.onShortcut(name => {
      if (name === 'stream') quickToggleStream()
      if (name === 'mute') { setMuteAll(!S.muteAll); toast(S.muteAll ? '🔇 Telas silenciadas' : '🔊 Som das telas ativado') }
    })
    D.onNotificationClick(tag => { if (isPin(tag)) watch(tag) })
    D.onUpdateReady(v => { $('#updateBar').classList.remove('hidden'); $('#updateBar span').textContent = `✨ A versão ${v} do DaTela foi baixada.` })
    $('#updateBtn').onclick = () => D.installUpdate()
    D.appInfo().then(i => { $('#appVersion').textContent = 'v' + i.version; appAudioOS = !!i.appAudio; if (i.store) $('#setAutostart').closest('label').classList.add('hidden') })
    D.setPrefs({ minimizeToTray: S.tray })
    applyShortcuts()
  } else {
    // Versão navegador: só pede permissão de notificação quando a pessoa liga a opção (nunca sozinho).
    // Aberto como arquivo (file://) o Chrome não guarda a escolha, então lá fica desativado.
    const canNotify = window.Notification && location.protocol !== 'file:'
    $('#webNotifRow').classList.toggle('hidden', !canNotify)
    if (canNotify) {
      $('#setWebNotif').checked = Notification.permission === 'granted'
      $('#setWebNotif').onchange = async () => {
        if (!$('#setWebNotif').checked) return
        const r = await Notification.requestPermission().catch(() => 'denied')
        $('#setWebNotif').checked = r === 'granted'
        if (r !== 'granted') toast('O navegador não liberou as notificações. Os avisos continuam aparecendo dentro do DaTela.', { kind: 'warn' })
      }
    }
  }
}

function liveRetune () {
  const vt = host.stream?.getVideoTracks()[0]
  if (vt) vt.contentHint = S.prio === 'motion' ? 'motion' : 'detail'
  for (const id of host.sentTo) { const pc = host.room?.getPeers()[id]?.connection; if (pc) applyTuning(pc) }
}

function reconnectAll () {
  const watching = [...conns.values()].filter(c => c.watching).map(c => c.pin)
  for (const c of [...conns.values()]) disconnect(c)
  const stream = host.stream
  openHostRoom()
  if (stream) host.sentTo.clear()
  for (const f of friends) connect(f.pin)
  watching.forEach(watch)
}

function init () {
  try { if (__PRIVACY_URL__.includes('SEU_USUARIO')) $('#privacyLink').parentElement.classList.add('hidden'); else $('#privacyLink').href = __PRIVACY_URL__ } catch {}
  sounds.setEnabled(S.sounds)
  bindUI()
  setMuteAll(S.muteAll)
  openHostRoom()
  for (const f of friends) connect(f.pin)
  const q = new URLSearchParams(location.search)
  const hashPin = (location.hash || '').replace('#', '')
  if (isPin(hashPin)) watch(hashPin)
  renderAll()
  showView('home')
  // ganchos para testes automatizados
  window.__telinha = { diagnostics, me, host, conns, friends: () => friends, addFriend, watch, stopWatching, startShare, stopShare, quickToggleStream, S, kick, changePin }
  if (q.get('test')) document.title += ' (teste)'
}

init()

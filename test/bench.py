# Mede o consumo de quem ASSISTE duas telas (uma em destaque, outra na faixa de baixo)
# e de quem TRANSMITE sem ninguém assistindo. Cada pessoa roda num Chrome separado.
# Uso: python3 test/bench.py <arquivo.html>
import asyncio, sys, time, tempfile, psutil
from playwright.async_api import async_playwright

PAGE = sys.argv[1] if len(sys.argv) > 1 else 'test.html'
URL = f'http://localhost:8081/{PAGE}?test=1'
FAKE = r"""
navigator.mediaDevices.getDisplayMedia = async (opts) => {
  window.__gdmOpts = opts;
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d'); let f = 0;
  setInterval(() => { g.fillStyle = `hsl(${(f*3)%360},60%,35%)`; g.fillRect(0,0,1920,1080); g.fillStyle='#fff'; g.font='120px sans-serif'; g.fillText('JOGO '+(f++), 200, 560); for (let i=0;i<40;i++){ g.fillRect((f*13+i*97)%1900, (i*53+f*7)%1060, 20, 20) } }, 33);
  const vs = c.captureStream(30);
  const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start();
  return new MediaStream([...vs.getVideoTracks(), ...d.stream.getAudioTracks()]);
};
"""
def setup(name):
    return FAKE + f"if (!localStorage.getItem('telinha:name')) localStorage.setItem('telinha:name', JSON.stringify('{name}'));"

def tree_stats(tag):
    procs = [p for p in psutil.process_iter(['cmdline']) if tag in ' '.join(p.info['cmdline'] or [])]
    rss = 0; cpu = 0.0
    for p in procs:
        try:
            rss += p.memory_full_info().uss; t = p.cpu_times(); cpu += t.user + t.system
        except psutil.Error: pass
    return rss, cpu, procs

async def measure(tag, secs=20):
    _, c0, _ = tree_stats(tag); t0 = time.time()
    samples = []
    while time.time() - t0 < secs:
        await asyncio.sleep(2); samples.append(tree_stats(tag)[0])
    _, c1, _ = tree_stats(tag)
    return max(samples) / 2**20, (c1 - c0) / (time.time() - t0) * 100

async def main():
    async with async_playwright() as p:
        ctxs = {}
        async def person(name):
            d = tempfile.mkdtemp(prefix=f'bench-{name}-')
            ctx = await p.chromium.launch_persistent_context(d, executable_path='/usr/bin/google-chrome', headless=True,
                viewport={'width': 1600, 'height': 900}, args=['--autoplay-policy=no-user-gesture-required'])
            pg = ctx.pages[0] if ctx.pages else await ctx.new_page()
            await pg.add_init_script(setup(name)); await pg.goto(URL)
            ctxs[name] = (ctx, pg, d)
            return pg
        A = await person('Ana'); C = await person('Caio'); B = await person('Bruno')
        pa = await A.evaluate('__telinha.me.pin'); pc = await C.evaluate('__telinha.me.pin')
        await B.evaluate(f"__telinha.addFriend('{pa}'); __telinha.addFriend('{pc}')")
        await B.wait_for_function("document.querySelectorAll('.friend.online').length === 2", timeout=40000)
        for H in (A, C):
            await H.click('#goLiveBtn'); await H.click('#goLiveConfirm')
        await asyncio.sleep(4)
        # quem transmite sem ninguém assistindo
        rssA, cpuA = await measure(ctxs['Ana'][2], 12)
        await B.wait_for_function("document.querySelectorAll('.friend.live').length === 2", timeout=20000)
        await B.evaluate(f"__telinha.watch('{pa}')"); await B.evaluate(f"__telinha.watch('{pc}')")
        await B.wait_for_function("[...document.querySelectorAll('.tile video')].filter(v => v.videoWidth > 0).length === 2", timeout=30000)
        await B.evaluate(f"(() => {{ const t = __telinha.conns.get('{pa}').tile; t.video.click() }})()")  # Ana em destaque, Caio na faixa
        await asyncio.sleep(12)
        res = await B.evaluate(f"""async () => {{
          const out = {{}};
          for (const pin of ['{pa}', '{pc}']) {{
            const c = __telinha.conns.get(pin); const pc = c.room.getPeers()[c.hostPeerId].connection; const st = await pc.getStats();
            st.forEach(s => {{ if (s.type === 'inbound-rtp' && s.kind === 'video') out[c.info.name] = `${{s.frameWidth}}x${{s.frameHeight}} @${{Math.round(s.framesPerSecond||0)}}fps` }})
          }}
          return out }}""")
        rssB, cpuB = await measure(ctxs['Bruno'][2], 20)
        heap = await B.evaluate("performance.memory ? Math.round(performance.memory.usedJSHeapSize/2**20) : -1")
        # Bruno volta pra aba Início (telas escondidas, só o som)
        await B.click('#tabHome'); await asyncio.sleep(10)
        res2 = await B.evaluate(f"""async () => {{
          const out = {{}};
          for (const pin of ['{pa}', '{pc}']) {{
            const c = __telinha.conns.get(pin); const pc = c.room.getPeers()[c.hostPeerId].connection; const st = await pc.getStats();
            st.forEach(s => {{ if (s.type === 'inbound-rtp' && s.kind === 'video') out[c.info.name] = `${{s.frameWidth}}x${{s.frameHeight}} @${{Math.round(s.framesPerSecond||0)}}fps` }})
          }}
          return out }}""")
        rssB2, cpuB2 = await measure(ctxs['Bruno'][2], 15)
        peak = await B.evaluate(f"""async () => {{ const c = __telinha.conns.get('{pa}'); if (!c.audio) return 'sem áudio'; const an = c.audio.gain.context.createAnalyser(); c.audio.gain.connect(an);
          await new Promise(r => setTimeout(r, 400)); const b = new Float32Array(an.fftSize); an.getFloatTimeDomainData(b); return Math.max(...b.map(Math.abs)).toFixed(2) }}""")
        capA = await A.evaluate("(() => { const t = __telinha.host.stream?.getVideoTracks()[0]; return t ? t.getConstraints().frameRate : null })()")
        print(f'[{PAGE}]')
        print(f'  Transmitindo sem ninguém assistindo (Ana): RAM {rssA:.0f} MB · CPU {cpuA:.0f}%')
        print(f'  Assistindo 2 telas (Bruno): RAM {rssB:.0f} MB · CPU {cpuB:.0f}% · JS heap {heap} MB · recebendo {res}')
        print(f'  Assistindo, mas na aba Início (Bruno): RAM {rssB2:.0f} MB · CPU {cpuB2:.0f}% · recebendo {res2} · som chegando: {peak}')
        print(f'  Captura da Ana com espectador (frameRate pedido): {capA}')
        for ctx, _, _ in ctxs.values(): await ctx.close()

asyncio.run(main())

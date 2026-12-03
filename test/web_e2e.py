import asyncio, sys, json
from playwright.async_api import async_playwright

URL = 'http://localhost:8081/test.html?test=1'
FAKE = r"""
navigator.mediaDevices.getDisplayMedia = async (opts) => {
  window.__gdmOpts = opts;
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d'); let f = 0;
  setInterval(() => { g.fillStyle = window.__fakeColor || '#2a6'; g.fillRect(0,0,1280,720); g.fillStyle='#fff'; g.font='90px sans-serif'; g.fillText('JOGO frame '+(f++), 120, 380) }, 33);
  const vs = c.captureStream(30);
  const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start();
  return new MediaStream([...vs.getVideoTracks(), ...d.stream.getAudioTracks()]);
};
"""
def setup(name, color):
    return FAKE + f"""
if (!localStorage.getItem('telinha:name')) {{ localStorage.setItem('telinha:name', JSON.stringify('{name}')); localStorage.setItem('telinha:color', JSON.stringify('{color}')) }}
"""

async def main():
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required'])
        async def page(name, color):
            ctx = await b.new_context(viewport={'width': 1400, 'height': 860})
            pg = await ctx.new_page()
            await pg.add_init_script(setup(name, color))
            pg.on('pageerror', lambda e, n=name: errors.append(f'{n} PAGEERROR: {e}'))
            pg.on('console', lambda m, n=name: errors.append(f'{n} console.{m.type}: {m.text}') if m.type == 'error' else None)
            await pg.goto(URL)
            return pg
        A = await page('Ana', '#ef4444'); B = await page('Bruno', '#22c55e'); C = await page('Carla', '#06b6d4')
        pa = await A.evaluate('__telinha.me.pin'); pb = await B.evaluate('__telinha.me.pin')
        print('PINs', pa, pb)
        await B.evaluate(f"__telinha.addFriend('{pa}')"); await C.evaluate(f"__telinha.addFriend('{pa}')"); await A.evaluate(f"__telinha.addFriend('{pb}')")
        await B.wait_for_selector('.friend.online', timeout=30000)
        print('B vê Ana online:', await B.text_content('.friend .f-name'))
        await A.wait_for_function("__telinha.host.guests.size === 2", timeout=30000)
        await asyncio.sleep(2)
        topo = {
          'A_host_peers': await A.evaluate("Object.keys(__telinha.host.room.getPeers()).length"),
          'B_in_A_room': await B.evaluate(f"Object.keys(__telinha.conns.get('{pa}').room.getPeers()).length"),
          'C_in_A_room': await C.evaluate(f"Object.keys(__telinha.conns.get('{pa}').room.getPeers()).length"),
        }
        print('Topologia (esperado 2,1,1):', topo)
        toasts = await A.eval_on_selector_all('.toast .t-text', 'els => els.map(e => e.textContent)')
        print('Toasts A:', toasts)

        # A entra ao vivo (versão web: abre modal e confirma)
        await A.click('#goLiveBtn'); await A.click('#goLiveConfirm')
        await B.wait_for_selector('.friend.live', timeout=15000)
        print('B vê:', await B.text_content('.friend.live .f-sub'))
        await B.wait_for_function("document.querySelector('.toast.live')", timeout=10000)
        print('Toast B:', await B.text_content('.toast.live .t-text'))
        await B.wait_for_function(f"__telinha.conns.get('{pa}').thumbUrl", timeout=20000)
        await asyncio.sleep(0.5)
        await B.screenshot(path='test/B_home_live.png')

        # B assiste clicando no card
        await B.click('.live-card')
        await B.wait_for_function("(() => { const v = document.querySelector('.tile video'); return v && v.videoWidth > 0 })()", timeout=20000)
        await asyncio.sleep(3)
        info = await B.evaluate(f"""async () => {{
          const c = __telinha.conns.get('{pa}');
          const an = c.audio.gain.context.createAnalyser(); c.audio.gain.connect(an);
          await new Promise(r => setTimeout(r, 400)); const buf = new Float32Array(an.fftSize); an.getFloatTimeDomainData(buf);
          const pc = c.room.getPeers()[c.hostPeerId].connection; const st = await pc.getStats(); let codec='', w=0, fps=0;
          const codecs = {{}}; st.forEach(s => {{ if (s.type==='codec') codecs[s.id]=s }});
          st.forEach(s => {{ if (s.type==='inbound-rtp' && s.kind==='video') {{ codec = codecs[s.codecId]?.mimeType; w = s.frameWidth; fps = s.framesPerSecond }} }});
          return {{ peak: Math.max(...buf.map(Math.abs)), codec, w, fps, gain: c.audio.gain.gain.value }}
        }}""")
        print('B recebendo:', info)
        await A.wait_for_function("document.querySelectorAll('#lbViewers .viewer').length === 1", timeout=10000)
        print('A barra ao vivo:', await A.text_content('#lbViewers'), '|', await A.text_content('#lbStats'))
        print('C vê espectadores de A:', await C.evaluate(f"__telinha.conns.get('{pa}').info.viewers.map(v=>v.name)"))

        # volume 200%
        await B.hover('.tile'); await B.fill('.tile .vol', '200'); await B.dispatch_event('.tile .vol', 'input')
        print('ganho 200%:', await B.evaluate(f"__telinha.conns.get('{pa}').audio.gain.gain.value"))
        await B.click('.tile .b-stats'); await asyncio.sleep(2.2)
        print('overlay B:', await B.text_content('.tile .t-stats'))
        await B.screenshot(path='test/B_stage.png')
        await A.screenshot(path='test/A_live.png')

        # C assiste, A remove C
        await C.evaluate(f"__telinha.watch('{pa}')")
        await C.wait_for_function("(() => { const v = document.querySelector('.tile video'); return v && v.videoWidth > 0 })()", timeout=20000)
        await A.wait_for_function("document.querySelectorAll('#lbViewers .viewer').length === 2", timeout=10000)
        await A.evaluate("(() => { const h = __telinha.host; for (const [id,g] of h.guests) if (g.name==='Carla') __telinha.kick(id) })()")
        await C.wait_for_function("document.querySelectorAll('.tile').length === 0", timeout=10000)
        print('C removida; A vê:', await A.text_content('#lbViewers'))

        # A troca de tela (B deve continuar vendo)
        old = await B.evaluate("document.querySelector('.tile video').srcObject.id")
        await A.evaluate("window.__fakeColor = '#a33'")
        await A.click('#lbSwitch'); await A.click('#goLiveConfirm')
        await B.wait_for_function(f"(() => {{ const v = document.querySelector('.tile video'); return v.srcObject && v.srcObject.id !== '{old}' && v.videoWidth > 0 }})()", timeout=20000)
        print('Troca de tela OK')

        # A para
        await A.click('#lbStop')
        await B.wait_for_function("!document.querySelector('.tile').classList.contains('playing')", timeout=10000)
        print('B após parar:', await B.text_content('.tile .t-msg'))
        await B.click('.tile .b-close')
        await A.wait_for_function("[...__telinha.host.guests.values()].every(g => !g.watching)", timeout=10000)
        print('B parou de assistir; B view home:', await B.evaluate("!document.querySelector('#home').classList.contains('hidden')"))

        # A fecha a página -> B vê offline
        await A.close()
        await B.wait_for_selector('.friend.offline', timeout=20000)
        print('B vê Ana offline após fechar')
        await b.close()
    print('ERROS:', *errors[:20], sep='\n  ')

asyncio.run(main())

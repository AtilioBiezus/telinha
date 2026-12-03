# Telinha — contexto do projeto

App de compartilhamento de tela entre amigos, no estilo Go Live do Discord. Uso interno, custo zero. Nasceu porque o Discord suspendeu o compartilhamento de tela e o vídeo no Brasil (ordem da ANPD, ago/2026). Responda sempre em **português**.

## Estado atual (03/12/2026)

- **Versão principal: o HTML** (`web/index.html`, distribuído como `Telinha-web.html`). Os amigos abrem o arquivo local no Chrome/Edge. Testado entre duas redes diferentes: conectou, teve som e a tela do usuário apareceu do outro lado.
- **App desktop (Electron, `.exe`):** pronto, mas o **Smart App Control (SAC)** do Windows 11 do usuário bloqueia, porque o app não tem assinatura digital. Só roda com o SAC desligado. Desktop e web usam o mesmo protocolo e conversam entre si.
- **Último problema real, correção ainda não confirmada:** a tela do amigo (DalPrá) ficava preta pro usuário (tinha som; a miniatura aparecia). O amigo transmitia em 1440p a 60 fps em H.264. Foram adicionados: troca automática de codec, redução automática de qualidade por espectador, limite manual "Qualidade máxima quando EU assisto" e aviso de captura preta. **Falta confirmar com eles.**

## Estrutura

```
src/renderer/   interface + rede (roda igual no Electron e no navegador)
  app.js        quase toda a lógica (rede, mídia, UI)
  index.html, styles.css, sounds.js, audio.js
src/net/        nostr.js (produção: relays Nostr fixos) | test.js (relay WebSocket local)
src/main/       Electron: main.js (janela, bandeja, seletor de tela, atalhos, notificações, updater), preload.js (window.desktop)
build.mjs       esbuild → src/renderer-dist/ (Electron) + web/index.html (arquivo único). `--test` usa o relay local
scripts/        after-pack.cjs (ícone/versão no .exe via resedit), installer.nsi + make-installer.mjs (instalador NSIS feito no Linux)
.github/workflows/  release.yml (instalador .exe + .appx da Store no windows-latest), pages.yml (web + privacidade no GitHub Pages)
test/           web_e2e.py, electron_e2e.mjs, bench.py, relay.mjs
site/           privacidade.html (pro GitHub Pages / Store)
```

## Comandos

- `npm install`
- `node build.mjs`: gera o HTML final (`web/index.html`) e o renderer do Electron
- `npm start`: roda o app desktop
- `npm run dist`: instalador oficial pelo electron-builder (**rodar no Windows**; no Linux o NSIS do electron-builder precisa do Wine, que não funcionou)
- `npm run installer-linux`: plano B no Linux (`electron-builder --dir` + `scripts/make-installer.mjs`, que usa o makensis)
- Testes (precisam de Playwright, google-chrome e xvfb para o Electron):
  1. `node test/relay.mjs` (relay local na porta 8787)
  2. `node build.mjs --test`
  3. `cd web && python3 -m http.server 8081`
  4. `python3 test/web_e2e.py` · `python3 test/bench.py test.html` · `xvfb-run node test/electron_e2e.mjs`

## Arquitetura de rede (importante)

- **Trystero 0.27** (estratégia Nostr), com uma lista fixa de 8 relays em `src/net/nostr.js`. A seleção automática por appId caía em relays pequenos e quebrava a descoberta. O usuário pode trocar os relays e configurar TURN em Configurações → Rede.
- **`APP_ID = 'telinha-v2-desktop-8q3z7m2k'`**: não mudar, senão as versões param de se enxergar.
- Cada pessoa tem um PIN de 4 dígitos e abre a sala `'pin-' + PIN` (senha `'telinha-pin-' + PIN`) como **anfitrião ativo**.
- Amigos entram na sala do PIN em modo **`passive: true`**: só se conectam ao anfitrião, nunca entre si (topologia estrela, verificada em teste).
- Ações Trystero:
  - `m` (JSON):
    - `hello` (convidado → anfitrião): `{name, color, pin, watching, maxH, maxFps}`
    - `state` (anfitrião → todos): `{name, color, pin, nonce, live, title, quality, viewers[]}`
    - `kick`
    - `fallback`: pede outro codec
    - `lower`: pede menos qualidade
    - `black`: avisa que a imagem chega preta
  - `thumb`: miniatura JPEG 320×180, a cada 15 s, só quando há convidados.
- Colisão de PIN: o anfitrião com `nonce` menor gera outro PIN.
- **Mídia:** `room.addStream(stream, {target: peerId})` só para quem clicou em Assistir.
  - `TelinhaPC` (subclasse de RTCPeerConnection, passada em `rtcPolyfill`): preferência de codec (`setCodecPreferences` + reordenação do SDP remoto, H.264 por padrão) e Opus estéreo a 256 kbps.
  - Ajustes por espectador (`peerLimits`/`applyTuning`): `maxBitrate`, `maxFramerate`, `scaleResolutionDownBy` e `degradationPreference`. São reaplicados a cada `signalingState === 'stable'`, porque a renegociação zera os ajustes.
  - `fallbackCodec`: troca o codec de uma pessoa via `encodings[0].codec` e, se falhar, reenvia o stream.
  - `watchVideoHealth` (lado de quem assiste): se os quadros não decodificam ou chegam pretos, pede `fallback` e depois `lower` (até 3 vezes).
- **Performance** (`bench.py`: quem assiste 2 telas caiu de 368 para 217 MB e de 40% para 24% de CPU; na aba Início, de 524 para 214 MB):
  - `desiredRecv`: cada tela pede uma resolução de acordo com o tamanho em que aparece. Tela pequena, aba oculta ou janela minimizada recebem 360p a 15 fps.
  - Sem espectadores, a captura cai para 5 fps (`updateCaptureRate`).
  - Um único AudioContext (`audio.js`), suspenso quando ocioso.
  - Miniatura via `ImageCapture`.
  - Render agrupado com `requestAnimationFrame`.
  - Vídeos pausados quando estão fora de vista.

## Limitações e decisões

- **O seletor de tela do navegador não pode ser trocado** na versão web (segurança do Chrome). O seletor estilo Discord existe só no Electron. O site consegue oferecer o "Compartilhar áudio do sistema", mas o Chrome **não deixa ligar sozinho**: a pessoa precisa clicar.
- **SignPath (assinatura grátis) foi descartada:** o SAC também bloqueia DLLs sem assinatura (o Electron traz várias), e a SignPath só assina binários do próprio projeto.
- **Caminho viável para o .exe com SAC ligado: Microsoft Store.** A conta individual é grátis, mas exige verificação com documento e selfie, e a Store assina o pacote. Já está preparado: target `appx` no `package.json` (placeholders `SEU_IDENTITY_NAME`/`SEU_PUBLISHER`, que vêm do Partner Center), ícones em `build/appx/`, política de privacidade e Modo offline. O usuário decidiu **ficar só com o HTML por enquanto**.
- Abrindo como arquivo (`file://`):
  - PIN e amigos ficam salvos por caminho do arquivo. Se o HTML mudar de pasta, gera PIN novo.
  - Notificação do navegador desativada, porque o Chrome não guarda a permissão (causava pop-up em loop).
- Sem servidor, quem transmite codifica uma vez por espectador. Bom para 2 a 4 amigos.
- Nunca testado em Windows real:
  - áudio `loopback` do Electron
  - `restrictOwnAudio` (evita eco)
  - H.264 por hardware
  - bandeja e ícone de sobreposição
  - relays públicos a partir do ambiente de desenvolvimento (só o usuário testou de verdade)

## Próximos passos possíveis

1. Confirmar com o amigo se a tela preta acabou. Se não acabou, pedir o 📊 da tela e o "Copiar diagnóstico" (Configurações → Rede).
2. GitHub: o projeto já tem git com commits. Falta criar o repositório público `telinha`, trocar `SEU_USUARIO_GITHUB` (`homepage`, `repository`, `build.publish`) e dar push. Depois, ligar o Pages (Source: GitHub Actions) para ter um link fixo da versão web e da página de privacidade.
3. Se quiserem o .exe com SAC ligado: Microsoft Store (ver acima).
4. Ideias: PWA (manifest e service worker) quando estiver no GitHub Pages; chat curto; reações.

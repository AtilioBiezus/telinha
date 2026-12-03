# DaTela (ex-Telinha) — contexto do projeto

> **Nome:** o app passou a se chamar **DaTela** em 03/12/2026, porque "Telinha" não estava disponível na Microsoft Store. Mudou só o texto que aparece para quem usa. Os identificadores internos continuam com "telinha" **de propósito** e não devem mudar: `APP_ID`, sala/senha `telinha-pin-`, chaves `telinha:` do localStorage, `com.telinha.app`, pasta de dados `%APPDATA%\Telinha` (fixada em `main.js`), repositório e URL do Pages. Na interface, o nome é tratado no masculino ("o DaTela").
> **Store (Partner Center, conta "biezus games"):** `identityName` `biezusgames.DaTela`, publisher `CN=32918BA2-3418-414B-AED6-3900BE768743`, já preenchidos em `package.json` → `build.appx`. O `release.yml` sempre gera o `.appx`.

App de compartilhamento de tela entre amigos, no estilo Go Live do Discord. Uso interno, custo zero. Nasceu porque o Discord suspendeu o compartilhamento de tela e o vídeo no Brasil (ordem da ANPD, ago/2026). Responda sempre em **português**.

## Estado atual (03/12/2026)

- **Versão principal: o HTML** (`web/index.html`, distribuído como `Telinha-web.html`). Os amigos abrem o arquivo local no Chrome/Edge. Testado entre duas redes diferentes: conectou, teve som e a tela do usuário apareceu do outro lado. **Também publicado em https://atiliobiezus.github.io/telinha/** (deploy automático a cada push na `main`, pelo `pages.yml`). PIN e amigos são salvos por origem, então o site e o arquivo local têm PINs diferentes.
- **App desktop (Electron, `.exe`):** pronto e **testado no Windows com o SAC desligado (funcionou)**. Com o SAC ligado é bloqueado, porque não tem assinatura digital. Desktop e web usam o mesmo protocolo e conversam entre si.
- **Tela preta do amigo (DalPrá): resolvida e confirmada no HTML** (troca automática de codec, redução de qualidade por espectador, limite "Qualidade máxima quando EU assisto", aviso de captura preta).
- **GitHub:** repositório público na conta **pessoal** `AtilioBiezus` (e-mail atilio.biezus@gmail.com). **Nunca usar a conta da Tog** (`atiliobiezustoglab`, que é a conta ativa do `gh` nesta máquina): usar `GH_TOKEN=$(gh auth token --user AtilioBiezus)`. O git local deste repo já usa o e-mail pessoal. Pages: https://atiliobiezus.github.io/telinha/
- **O ambiente agora é Windows** (`D:\telinha\telinha`), não mais o Linux original.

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
  - No Windows: `node test/app_audio_e2e.mjs` (som de um aplicativo só, ponta a ponta; toca um tom de 440 Hz) e `node test/screenshots.mjs` (capturas da Store em `store/screenshots/`). Depois, `node build.mjs` de novo para voltar o `web/index.html` de produção.
  - O npm desta máquina bloqueia scripts de instalação: o binário do Electron vem de `node node_modules/electron/install.js`.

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
- **Pesquisa de assinatura (dez/2026):**
  - Certificado autoassinado **não serve**: o SAC só aceita certificados de autoridades do Microsoft Trusted Root Program, e não existe lista de exceção por app. Instalar o certificado na máquina do amigo não resolve.
  - Azure Artifact Signing (ex-Trusted Signing, ~US$ 10/mês): para pessoa física, só EUA e Canadá. **Brasil não é aceito.**
  - Certum Open Source Code Signing (para pessoa física, ~€ 69/ano + token ou nuvem): é um caminho pago possível, mas exige assinatura RSA (o SAC não aceita ECC) e não foi confirmado com o SAC.
  - Por isso, as opções a custo zero são a Store e o próprio HTML/site.
- Abrindo como arquivo (`file://`):
  - PIN e amigos ficam salvos por caminho do arquivo. Se o HTML mudar de pasta, gera PIN novo.
  - Notificação do navegador desativada, porque o Chrome não guarda a permissão (causava pop-up em loop).
- Sem servidor, quem transmite codifica uma vez por espectador. Bom para 2 a 4 amigos.
- **Som da transmissão** (problema real: o amigo transmitia a janela do Rust e ia junto a call do Discord, dando eco):
  - **Desktop (Windows build 20348+, ou seja, Windows 11):** ao transmitir uma *janela* com som, o `main.js` acha o PID dono da janela (`koffi` → `GetWindowThreadProcessId`) e captura só o som desse processo e dos filhos com o `loopback-capture` (WASAPI process loopback). O PCM (s16, estéreo, 48 kHz) vai por IPC (`app-audio`) e vira trilha no renderer via `MediaStreamTrackGenerator` + `AudioData` (`attachAppAudio`). `appAudioGen` evita que a troca de janela ao vivo desligue a captura nova. Tela inteira continua com o `loopback` do sistema. Se falhar, cai no som do PC com aviso. Testado ponta a ponta e no app empacotado (100% da energia em 440 Hz, sem vazamento).
  - **Web:** pede `windowAudio: 'window'` ao Chrome (fallback sem ele se der TypeError). O MDN diz que o Chrome 141+ só aceita `exclude`/`system`, mas o Chrome 158 aceitou o valor. Falta confirmar com o amigo se o seletor do Chrome oferece "áudio da janela".
  - Volume: a captura por processo vem no volume da sessão do app (pico baixo nos testes). Quem assiste pode subir até 200%.
- O app desktop rodou no Windows do usuário com o SAC desligado. Ainda não foram confirmados um por um:
  - áudio `loopback` do Electron (o som de um aplicativo só foi testado aqui, com um tom; falta testar com um jogo de verdade)
  - `restrictOwnAudio` (evita eco)
  - H.264 por hardware
  - bandeja e ícone de sobreposição
  - relays públicos a partir do ambiente de desenvolvimento (só o usuário testou de verdade)

## Próximos passos possíveis

1. Microsoft Store: identidade já preenchida. Falta enviar o .appx numa submissão (visibilidade "disponível, mas não detectável"), com a listagem pt-BR, as capturas e as notas de certificação.
2. Se a tela preta voltar: pedir o 📊 da tela e o "Copiar diagnóstico" (Configurações → Rede).
3. O usuário não quer, por ora: chat, reações, PWA.

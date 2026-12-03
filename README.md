# 📺 Telinha

Compartilhamento de tela entre amigos, no estilo do Go Live do Discord. Grátis, sem servidor e sem conta.

## Instalar (amigos)

1. Baixe o `Telinha-Setup-x.y.z.exe` e abra.
2. O Windows vai mostrar "O Windows protegeu o computador", porque o app não tem assinatura digital (que é paga). Clique em **Mais informações → Executar assim mesmo**.
3. Pronto: a Telinha abre, aparece na Área de Trabalho e fica na bandeja perto do relógio.

## Como usar

- **Seu PIN** aparece no canto inferior esquerdo. Passe ele pros amigos.
- **Adicionar amigo:** clique em **＋** e digite o PIN da pessoa. A lista mostra quem está online e quem está **ao vivo** (com o nome do jogo/janela).
- **Transmitir:** clique no ícone de monitor. Escolha o aplicativo ou a tela, a resolução (até Original), o FPS (até 60) e se quer levar o **som do PC**.
- **Assistir:** clique em **Assistir** no amigo ao vivo, ou no card dele na tela inicial. Dá pra assistir várias pessoas ao mesmo tempo.
- Em cada tela você tem:
  - volume de 0 a 200%
  - estatísticas (resolução, fps, codec, ping, conexão direta ou via TURN)
  - **⧉ janela separada**, que pode ficar fixada no topo
  - destaque
  - tela cheia (ou duplo clique)
- Quem transmite vê quem está assistindo. Botão direito numa pessoa: parar de enviar pra ela.
- **Atalhos globais**, que funcionam com o jogo em tela cheia:
  - `Ctrl+Shift+S` começa ou para a transmissão. Se você já transmitiu antes, volta a transmitir a mesma janela.
  - `Ctrl+Shift+M` silencia todas as telas.
  - Dá pra mudar os dois em Configurações → Atalhos.
- **Avisos:** notificação quando um amigo entra ao vivo, quando alguém começa a assistir você e quando alguém te adiciona. Tem sons, que podem ser desligados.
- **Windows:** pode abrir junto com o Windows e continua na bandeja ao fechar.

## Como funciona

- Cada pessoa mantém uma "sala" com o próprio PIN. Os amigos entram na sua sala em modo passivo (só conectam com você, não entre si), e assim veem seu status e uma miniatura da tela.
- Ao clicar em Assistir, você passa a enviar a tela só pra quem pediu.
- O vídeo vai **direto do seu PC pro PC do amigo** (WebRTC, criptografado). Relays públicos gratuitos (Nostr) servem só pra um PC achar o outro.
- O codec padrão é **H.264**, que normalmente usa a placa de vídeo e quase não pesa no jogo. Dá pra trocar por AV1, VP9 ou VP8.
- O áudio vai em estéreo, com qualidade de até 256 kbps.

**Limite:** quem transmite manda uma cópia pra cada pessoa assistindo. Em 1080p30 são uns 5 Mbps de upload por pessoa. Se a internet for fraca, use 720p.

**Se alguém não conseguir conectar** (4G ou alguns provedores bloqueiam conexão direta): crie um servidor TURN grátis (ex.: Metered / Open Relay) e cole os dados em Configurações → Rede, em todos os PCs.

**Versão navegador:** o arquivo `web/index.html` é a mesma Telinha rodando no Chrome/Edge (sem bandeja nem atalhos). Ela conversa com o app, então serve pra quem quiser assistir sem instalar. Hospede de graça no GitHub Pages.

## Privacidade

A Telinha não tem servidor, conta nem coleta de dados. Veja a [Política de privacidade](PRIVACY.md). Em Configurações → Rede → **Modo offline**, ela para de se conectar em qualquer coisa.

## Distribuição

- **Instalador .exe:** gerado pelo GitHub Actions a cada versão (aba Releases). Não tem assinatura digital, então o Windows mostra o aviso do SmartScreen. Em PCs com o **Smart App Control** ligado, ele é bloqueado.
- **Microsoft Store:** a Store assina o pacote, então ele funciona mesmo com o Smart App Control ligado. A conta de desenvolvedor individual é grátis. O pacote `.appx` é gerado pelo mesmo workflow quando as variáveis `STORE_IDENTITY_NAME`, `STORE_PUBLISHER` e `STORE_PUBLISHER_NAME` estão cadastradas no repositório.
- **Versão navegador:** publicada no GitHub Pages pelo workflow `pages.yml`.

## Desenvolver

```bash
npm install
npm start            # roda o app em modo desenvolvimento
npm run dist         # gera o instalador (rode no Windows)
```

- Código do app: `src/main/` (janela, bandeja, atalhos, seletor de tela) e `src/renderer/` (interface e rede).
- **Instalador automático no GitHub (grátis):**
  1. Suba o projeto num repositório público.
  2. Em `package.json`, troque `SEU_USUARIO_GITHUB` pelo seu usuário (campos `homepage`, `repository` e `build.publish`).
  3. Para gerar só o instalador: aba **Actions → Gerar instalador → Run workflow**.
  4. Para publicar uma versão: aumente `version` no `package.json` e rode `git tag v1.0.1 && git push --tags`. Isso cria um Release, e a Telinha dos amigos **se atualiza sozinha**. A atualização automática só funciona em quem instalou por um instalador gerado assim.

## License

MIT — see [LICENSE](LICENSE). Telinha is a peer-to-peer screen sharing app for friends (Electron + WebRTC), built on [Trystero](https://github.com/dmotz/trystero) (MIT).

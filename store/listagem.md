# DaTela: textos para a Microsoft Store (Partner Center)

Copie cada bloco no campo correspondente da submissão.

## Preço e disponibilidade

- **Preço:** Grátis
- **Mercados:** Brasil (ou todos)
- **Visibilidade:** Público, marcando **"Disponibilizar este produto, mas não torná-lo detectável na Store"**. Só quem tem o link direto encontra o app.

## Propriedades

- **Categoria:** Social
- **Política de privacidade:** https://atiliobiezus.github.io/telinha/privacidade.html
- **Site:** https://atiliobiezus.github.io/telinha/
- **Contato de suporte:** o seu e-mail pessoal, ou https://github.com/AtilioBiezus/telinha/issues

## Classificação etária (questionário IARC)

- **Categoria:** "Aplicativo" (não é jogo).
- **Os usuários podem interagir ou trocar conteúdo?** **Sim**: transmissão de tela e áudio entre amigos que trocaram PIN.
- **Compartilha a localização?** Não.
- **Compras digitais?** Não.
- **Conteúdo gerado pelo app** (violência, sexo, drogas etc.): **Não**.

## Listagem em português (Brasil)

**Nome do produto:** DaTela

**Descrição:**

```
Compartilhe a tela com seus amigos, do jeito do "Ao vivo" do Discord.

O DaTela é um app simples e gratuito para transmitir a tela (jogos, vídeos, o que quiser) para amigos, com som, em alta qualidade. Cada pessoa tem um PIN de 4 números: adicione o PIN de um amigo e pronto, ele aparece na sua lista. Quando ele entrar ao vivo, é só clicar em Assistir.

• Sem conta, sem cadastro e sem servidor: a imagem vai direto do seu PC para o dos seus amigos, criptografada.
• Escolha a tela ou a janela que quer mostrar, com o som do sistema.
• Assista a várias telas ao mesmo tempo, com miniaturas e volume separado para cada pessoa.
• A qualidade se ajusta sozinha à internet de cada amigo.
• Você vê quem está assistindo e pode remover alguém da sua transmissão.
• Fica na bandeja perto do relógio e avisa quando um amigo entra ao vivo.
• Modo offline: desliga toda a conexão quando você quiser.

Feito para grupos pequenos de amigos (2 a 4 pessoas assistindo ao mesmo tempo).
```

**Recursos do produto** (um por linha):

```
Compartilhamento de tela com som do sistema
Conexão direta entre amigos, sem conta e sem servidor
Amigos adicionados por PIN de 4 números
Várias telas ao mesmo tempo, com volume separado
Qualidade automática por espectador
Lista de quem está assistindo
Ícone na bandeja e aviso quando um amigo entra ao vivo
Modo offline
```

**Termos de pesquisa** (até 7): `compartilhar tela`, `transmitir tela`, `ao vivo`, `screen share`, `stream`, `amigos`, `discord`

**Copyright:** © 2026 biezus games

**Capturas de tela:** pelo menos 1, em 1366×768 ou maior. Sugestões:
1. Tela inicial com a lista de amigos e as miniaturas.
2. Assistindo à tela de um amigo, com a lista de espectadores.
3. Seletor de tela/janela (estilo Discord).
4. Configurações de qualidade.

## Notas para a certificação

Campo "Notas para certificação" (em inglês, porque quem testa pode não falar português):

```
DaTela is a peer-to-peer screen sharing app for small groups of friends. There is no account, login or server.

How to test:
1. Install and open DaTela on two Windows PCs (or two user profiles). Each one shows its own 4-digit PIN on the home screen ("Seu PIN" = "Your PIN").
2. On PC B, click the "+" button ("Adicionar amigo pelo PIN" = add friend by PIN) and type the PIN from PC A.
3. On PC A, click "Transmitir tela" (Share screen), pick a screen or window and click "Ao vivo" (Go live).
4. On PC B, click "Assistir" (Watch) on PC A's card. The screen of PC A appears, with audio.

Connection discovery uses public Nostr relays (WebSocket) and the media goes directly between the PCs through WebRTC (encrypted). With a single PC, the app opens normally, shows the PIN and lets you configure everything, but there is nobody to watch.

Settings → Rede → "Modo offline" turns off all network activity.
Privacy policy: https://atiliobiezus.github.io/telinha/privacidade.html
```

## Justificativa do `runFullTrust` (se o Partner Center pedir)

```
DaTela is a desktop app built with Electron (Win32, packaged with the Desktop Bridge). runFullTrust is required to run the Win32 executable. The app uses it to capture the screen/window and system audio that the user explicitly chooses to share, to show a notification area (tray) icon, and to start with Windows when the user turns this option on in Settings.
```

# Política de privacidade da Telinha

*Última atualização: 3 de dezembro de 2026*

A Telinha é um app gratuito e de código aberto para compartilhar a tela entre amigos. Ela **não tem servidor próprio, não tem conta, não coleta estatísticas e não vende nem guarda dados** de ninguém.

## O que fica no seu computador
Seu nome, a cor do avatar, seu PIN, sua lista de amigos e suas configurações ficam salvos **só no seu PC**. Desinstalar o app ou limpar os dados do navegador apaga tudo.

## O que sai do seu computador, e para onde
- **Para os seus amigos (direto, de PC para PC):** quando você está com a Telinha aberta, quem tem o seu PIN recebe seu nome, a cor do avatar, se você está ao vivo, o nome da janela que está sendo transmitida e uma miniatura dela (a cada 15 segundos). Só quem **você** autoriza clicando em "Assistir" recebe o vídeo e o áudio da sua tela. Tudo vai criptografado (WebRTC/DTLS-SRTP).
- **Para os relays públicos de descoberta (Nostr):** para um PC achar o outro, a Telinha troca mensagens curtas e **criptografadas com o PIN** por relays públicos (a lista fica em Configurações → Rede). Os relays veem o seu endereço IP e mensagens cifradas. Não veem o seu nome, a sua tela nem o seu PIN.
- **Para servidores STUN (Google e Cloudflare):** usados só pra descobrir o seu endereço de internet e permitir a conexão direta. Eles veem o seu IP.
- **Para um servidor TURN, se você configurar um:** nesse caso o vídeo pode passar por ele (ainda criptografado).

## Como desligar
Em **Configurações → Rede → Modo offline**, a Telinha para de se conectar em qualquer coisa. Você também pode trocar os relays por outros da sua escolha.

## Serviços de terceiros
- Relays Nostr: cada relay tem a própria política. Os da lista padrão são operados por terceiros independentes.
- STUN do Google: https://policies.google.com/privacy · STUN da Cloudflare: https://www.cloudflare.com/privacypolicy/

## Contato
Abra uma issue no repositório do projeto no GitHub.

---

## Privacy policy (English summary)
Telinha has no servers, accounts or analytics. Settings stay on your PC. Your screen is sent only to the people you approve, directly and encrypted (WebRTC). To find each other, the app exchanges short PIN-encrypted messages through public Nostr relays and uses Google/Cloudflare STUN servers, which can see your IP address. "Offline mode" (Settings → Network) disables all network activity.

// Descoberta via relays públicos Nostr (grátis, sem conta). Trystero, licença MIT.
// Usamos uma lista fixa de relays grandes e estáveis; todo mundo conecta nos mesmos, então todos se encontram.
import { joinRoom as jr, getRelaySockets } from 'trystero'

export const DEFAULT_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
  'wss://nostr.mom',
  'wss://offchain.pub',
  'wss://nostr-pub.wellorder.net'
]

export const joinRoom = ({ relayUrls, ...config }, roomId) =>
  jr({ ...config, relayConfig: { urls: relayUrls?.length ? relayUrls : DEFAULT_RELAYS } }, roomId)

export const relayStatus = () => Object.entries(getRelaySockets()).map(([url, ws]) => ({ url, open: ws.readyState === 1 }))

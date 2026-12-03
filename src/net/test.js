// Só para testes: relay WebSocket local.
import { joinRoom as jr, getRelaySockets } from '@trystero-p2p/ws-relay'
const url = new URLSearchParams(location.search).get('relay') || 'ws://127.0.0.1:8787'
export const DEFAULT_RELAYS = [url]
export const joinRoom = ({ relayUrls, ...config }, roomId) => jr({ ...config, relayConfig: { urls: relayUrls?.length ? relayUrls : [url] } }, roomId)
export const relayStatus = () => Object.entries(getRelaySockets()).map(([u, ws]) => ({ url: u, open: ws.readyState === 1 }))

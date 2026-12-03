import { createWsRelayServer } from '@trystero-p2p/ws-relay/server'
const s = createWsRelayServer({ port: 8787, host: '127.0.0.1' })
await s.ready
console.log('relay up', s.address())

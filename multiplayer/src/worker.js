// Cloudflare Worker entry for the shared museum room.
// GET /health          JSON liveness and deployed release identity
// GET /room (upgrade)  WebSocket into the single MuseumRoom Durable Object

import { createMuseumRoom } from '../../src/multiplayer/room.js'
import * as protocol from '../../src/multiplayer/protocol.js'
import { defineMuseumRoom } from './museumRoomObject.js'
import { createWorker } from './router.js'

export const MuseumRoom = defineMuseumRoom({ createRoom: createMuseumRoom, protocol })

export default createWorker({ protocol })

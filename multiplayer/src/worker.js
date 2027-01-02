// Cloudflare Worker entry for the shared museum room.
// GET /health          JSON liveness and deployed release identity
// GET /room (upgrade)  WebSocket into the single MuseumRoom Durable Object
// GET /status (upgrade)         the admin dashboard, which then signs in
// GET /status/server (upgrade)  the onion server, which reports how it is

import { createMuseumRoom } from '../../src/multiplayer/room.js'
import * as protocol from '../../src/multiplayer/protocol.js'
import { STATUS_NAME } from './config.js'
import { defineMuseumRoom } from './museumRoomObject.js'
import { createWorker } from './router.js'
import { StatusDesk } from './statusDesk.js'

const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol })

// One class for rooms, the ledger and the status desk, so no migration is
// needed and an older release can still be put back.
export class MuseumRoom {
  constructor(ctx, env) {
    const isDesk = Boolean(ctx.id?.equals?.(env.MUSEUM_ROOM.idFromName(STATUS_NAME)))
    this.actor = isDesk ? new StatusDesk(ctx, env) : new Room(ctx, env)
  }

  fetch(request) {
    return this.actor.fetch(request)
  }

  webSocketMessage(socket, message) {
    return this.actor.webSocketMessage(socket, message)
  }

  webSocketClose(socket) {
    return this.actor.webSocketClose(socket)
  }

  webSocketError(socket) {
    return this.actor.webSocketError(socket)
  }

  alarm() {
    return this.actor.alarm()
  }
}

export default createWorker({ protocol })

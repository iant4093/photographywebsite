// SharedWorker entry: every tab on this origin talks to one real room core,
// so local multiplayer exercises the same logic as the Cloudflare room.
import { attachLocalRoom } from './transport.js'

attachLocalRoom(self)

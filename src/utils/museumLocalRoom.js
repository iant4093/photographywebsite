// Retired BroadcastChannel-only room. The room now lives in src/multiplayer;
// this alias keeps older call sites working while they move to openMuseumRoom.
import { openMuseumRoom } from '../multiplayer/client'

export function openMuseumLocalRoom(onRosterChange, requestFrames) {
    return openMuseumRoom({ url: 'local', onRosterChange, requestFrames })
}

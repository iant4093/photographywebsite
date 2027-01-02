import * as THREE from 'three'

// Three updates world matrices even for invisible descendants. Closed rooms
// and the gallery on the other side of a portal can skip that entire walk.
export function updateVisibleGroupMatrices(force) {
    if (this.visible) THREE.Group.prototype.updateMatrixWorld.call(this, force)
}

import * as THREE from 'three'
import { MUSEUM_DIMENSIONS } from './museumLayout'

// From inside one of the gallery's rooms the hall shows only through the
// doorway. Returns whether a camera can see any of it: from anywhere else, always.
const INSIDE = 0.3
// (With the wall about it and over it: some of that is the hall's as well.)
const SLACK = 0.6
const AT = new THREE.Vector3()
const VIEW = new THREE.Matrix4()
const FRUSTUM = new THREE.Frustum()

export function createMuseumHallSight(rooms) {
    const places = rooms.map(({ side, innerX, centerZ, bounds }) => ({
        side, innerX, bounds,
        doorway: new THREE.Box3(
            new THREE.Vector3(innerX - INSIDE, -SLACK, centerZ - MUSEUM_DIMENSIONS.doorwayWidth / 2 - SLACK),
            new THREE.Vector3(innerX + INSIDE, MUSEUM_DIMENSIONS.roomCeilingY, centerZ + MUSEUM_DIMENSIONS.doorwayWidth / 2 + SLACK),
        ),
    }))
    return camera => {
        const { x, y, z } = AT.setFromMatrixPosition(camera.matrixWorld)
        const room = places.find(({ side, innerX, bounds }) => (x - innerX) * side > INSIDE
            && x > bounds.minX && x < bounds.maxX && z > bounds.minZ && z < bounds.maxZ)
        if (!room || y > MUSEUM_DIMENSIONS.roomCeilingY) return true
        VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        return FRUSTUM.setFromProjectionMatrix(VIEW, camera.coordinateSystem, camera.reversedDepth).intersectsBox(room.doorway)
    }
}

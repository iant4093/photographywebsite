import { museumSceneTextures } from './museumCompileSlices'

// The shapes of an album or a photo room are lent out by their themes, which keep
// them for the next visit, so nobody lets go of the copies the graphics side has:
// every room somebody had been in stayed there, all visit long. What the rest of
// the gallery still shows is left alone, and what is wanted again goes up again.
// `pictures`: of its pictures as well. On a phone every kind of photo room somebody
// had been in left seventy megabytes of them there, until the browser closed the page;
// the ones wanted again are sent again while that room is got ready.
export function letGoOfStage(stage, gallery, { pictures = false } = {}) {
    const kept = new Set()
    gallery?.traverse(object => { if (object.geometry) kept.add(object.geometry) })
    const gone = new Set()
    stage.traverse(object => {
        // (A batch lets go of its own, and only once.)
        if (object.isInstancedMesh) object.dispose()
        if (!object.geometry || object.isBatchedMesh || kept.has(object.geometry)) return
        gone.add(object.geometry)
    })
    gone.forEach(geometry => geometry.dispose())
    if (pictures) {
        const shown = new Set(gallery ? museumSceneTextures(gallery) : [])
        // (One whose pixels are gone from the page could not be sent again.)
        for (const texture of museumSceneTextures(stage)) if (!shown.has(texture) && !texture.userData.pixelsGone) texture.dispose()
    }
    return gone.size
}

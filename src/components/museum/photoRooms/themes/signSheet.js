import * as THREE from 'three'
import { signTexture } from '../kit'

// A room's small signs on one picture, a draw and an upload fewer for each.
// `places`: { name: [x, y, width, height, draw(context, width, height)] } in
// pixels from its top left; each is drawn as if it had a canvas to itself.
export function signSheet(key, width, height, places) {
    let picture = null
    const planes = new Map()
    const sheet = {
        places, size: [width, height],
        get texture() {
            return picture ??= signTexture(key, width, height, context => {
                for (const [x, y, wide, high, draw] of Object.values(places)) {
                    context.save()
                    context.beginPath()
                    context.rect(x, y, wide, high)
                    context.clip()
                    context.translate(x, y)
                    draw(context, wide, high)
                    context.restore()
                }
            })
        },
        // A shape that showed the whole of a sign's own picture, to show its place on the sheet.
        fit(geometry, name) {
            const [x, y, wide, high] = places[name]
            const uv = geometry.getAttribute('uv')
            for (let index = 0; index < uv.count; index += 1) uv.setXY(index, (x + uv.getX(index) * wide) / width, 1 - (y + (1 - uv.getY(index)) * high) / height)
            return geometry
        },
        // (Kept: one for each size a sign is put up in.)
        plane(name, wide, high) {
            const key = `${name}:${wide}:${high}`
            if (!planes.has(key)) planes.set(key, sheet.fit(new THREE.PlaneGeometry(wide, high), name))
            return planes.get(key)
        },
    }
    return sheet
}

import { seeded } from '../kit'
import { prebuilt } from './roomPrebuild'
import { snowGeometry } from './snowDrifts'

// Winter in the glade: snow banked along the path, drifted over the grass and
// round every trunk, and lying on the logs and the bench. One mesh, all of it
// low enough to walk through.
function buildSnow({ trunks, ring, logs, bench, pathX, pathWidth, blocked, streamX }) {
    const random = seeded(505)
    const drifts = []
    const free = (x, z, reach) => Math.abs(x - streamX) > 1.6 + reach * 0.5 && !(z > -1.6 && Math.abs(x) < 2.2) && Math.abs(x - pathX(z)) > pathWidth(z) / 2 + reach * 0.42 && !blocked(x, z)
    for (const [x, , z] of trunks) drifts.push({ position: [x + 0.15, -0.02, z + 0.2], turn: random() * 6, scale: [2.9 + random() * 0.8, 0.34, 2.6 + random() * 0.6], pool: true, grain: 0.3 })
    for (const [x, z] of ring) drifts.push({ position: [x, -0.02, z], turn: random() * 6, scale: [3.6, 0.42, 3.2], pool: true, grain: 0.55 })
    // Banks where the path is kept clear.
    for (let z = -2.6; z > -28; z -= 1.9) for (const side of [-1, 1]) {
        const x = pathX(z) + side * (pathWidth(z) / 2 + 0.55 + random() * 0.25)
        if (blocked(x, z)) continue
        drifts.push({ position: [x, -0.03, z], turn: Math.atan2(pathX(z - 1) - pathX(z + 1), -2) + Math.PI + (random() - 0.5) * 0.25, scale: [1.0 + random() * 0.5, 0.2 + random() * 0.1, 2.5 + random() * 0.7], pool: true, grain: 0.3 })
    }
    // And broad drifts over the open ground.
    for (let index = 0; index < 90; index += 1) {
        const x = (random() - 0.5) * 34
        const z = -1 - random() * 36
        const wide = 3 + random() * 3.6
        if (!free(x, z, wide)) continue
        drifts.push({ position: [x, -0.04, z], turn: random() * 6, scale: [wide, 0.16 + random() * 0.14, wide * (0.55 + random() * 0.3)], pool: true, grain: 0.42 })
    }
    for (const { position: [x, , z], size: [w, height, d], rotationY = 0 } of logs) {
        drifts.push({ position: [x, height * 0.86, z], turn: rotationY, scale: [w * 0.86, 0.13, d * 0.52], grain: 0.16 })
    }
    if (bench) drifts.push({ position: [bench.position[0] + 0.02, 0.475, bench.position[2]], scale: [0.4, 0.05, 1.6], grain: 0.12 })
    return snowGeometry(drifts)
}

export const forestSnow = (id, layout) => prebuilt(`forest-snow:${id}`, () => buildSnow(layout()))

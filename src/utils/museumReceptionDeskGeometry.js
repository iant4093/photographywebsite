import { mergeFixtureParts, sweepRectangleProfile } from './museumFixtureGeometry'
import * as THREE from 'three'

export function createMuseumReceptionFacadeGeometry(desk) {
    const { bottomY, topY, depth, bevel } = desk.facade
    const y = original => bottomY + (original + 0.67) / 1.36 * (topY - bottomY)
    const shape = new THREE.Shape()
    shape.moveTo(-1.72, y(-0.67))
    shape.quadraticCurveTo(-1.86, y(-0.65), -1.9, y(-0.48))
    shape.lineTo(-2.12, y(0.47))
    shape.quadraticCurveTo(-2.16, y(0.66), -1.94, y(0.69))
    shape.lineTo(1.94, y(0.69))
    shape.quadraticCurveTo(2.16, y(0.66), 2.12, y(0.47))
    shape.lineTo(1.9, y(-0.48))
    shape.quadraticCurveTo(1.86, y(-0.65), 1.72, y(-0.67))
    shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: true, bevelSegments: 3,
        bevelSize: bevel, bevelThickness: bevel, curveSegments: 16,
    })
    geometry.translate(0, 0, -depth / 2)
    geometry.computeVertexNormals()
    return geometry
}

// Joinery that turns the extruded facade into made furniture: an ogee cornice
// under the counter, a plinth bead, raised-and-fielded end panels and brass
// stringing around the name panel. Built once; wood and brass are two draws.
export function createMuseumReceptionDetailGeometry(desk) {
    const wood = []
    const brass = []
    const { cornice, plinthBead, endPanels, panel } = desk
    const height = cornice.topY - cornice.bottomY
    const plan = (halfWidth, halfDepth, points) => sweepRectangleProfile({ halfWidth, halfHeight: halfDepth, points }).rotateX(-Math.PI / 2)
    // The cornice starts 4 cm inside the slanted carcass sides so it seats
    // into them, then steps out in a fillet, cove and ogee under the counter.
    wood.push(plan(cornice.halfWidth, cornice.halfDepth, [
        { out: -0.04, h: cornice.bottomY, color: '#d7c3ad' }, { out: 0, h: cornice.bottomY, color: '#d7c3ad' },
        { out: 0, h: cornice.bottomY + height * 0.12, color: '#e8d6c0' }, { out: 0.006, h: cornice.bottomY + height * 0.18, color: '#cbb59e' },
        { out: 0.012, h: cornice.bottomY + height * 0.3, color: '#bba48c' }, { out: 0.028, h: cornice.bottomY + height * 0.5, color: '#e3d0b9' },
        { out: 0.04, h: cornice.bottomY + height * 0.72, color: '#f0dfc9' }, { out: 0.046, h: cornice.bottomY + height * 0.86, color: '#d8c4ad' },
        { out: 0.046, h: cornice.topY - 0.001, color: '#d8c4ad' }, { out: -0.04, h: cornice.topY - 0.001 },
    ]))
    wood.push(plan(plinthBead.halfWidth, plinthBead.halfDepth, [
        { out: -0.03, h: plinthBead.y, color: '#a99079' }, { out: 0.012, h: plinthBead.y, color: '#a99079' },
        { out: 0.016, h: plinthBead.y + plinthBead.height * 0.45, color: '#e5d2bb' }, { out: 0.008, h: plinthBead.y + plinthBead.height, color: '#cdb8a0' },
        { out: -0.03, h: plinthBead.y + plinthBead.height },
    ]))
    // Fielded panels: a bevelled raise inside a flat margin, seated 1 mm
    // into the facade front.
    const [panelWidth, panelHeight] = endPanels.size
    const raise = new THREE.Shape()
    const fieldInset = 0.028
    raise.moveTo(-panelWidth / 2 + fieldInset, -panelHeight / 2 + fieldInset)
    raise.lineTo(panelWidth / 2 - fieldInset, -panelHeight / 2 + fieldInset)
    raise.lineTo(panelWidth / 2 - fieldInset, panelHeight / 2 - fieldInset)
    raise.lineTo(-panelWidth / 2 + fieldInset, panelHeight / 2 - fieldInset)
    raise.closePath()
    const field = new THREE.ExtrudeGeometry(raise, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.022, bevelSegments: 1 })
    for (const x of endPanels.xs) {
        wood.push(field.clone().translate(x, endPanels.y, endPanels.frontZ + 0.007))
        // A small cock bead frames each panel.
        wood.push(sweepRectangleProfile({ halfWidth: panelWidth / 2, halfHeight: panelHeight / 2, points: [
            { out: 0.012, h: -0.001, color: '#b39b83' }, { out: 0.012, h: 0.004, color: '#e2cfb8' }, { out: 0.006, h: 0.01, color: '#efdec8' },
            { out: 0, h: 0.004, color: '#c8b29a' }, { out: 0, h: -0.001 },
        ] }).translate(x, endPanels.y, endPanels.frontZ))
    }
    field.dispose()
    // Brass stringing just outside the name panel's edge.
    const [nameWidth, nameHeight] = panel.size
    const string = []
    for (let index = 0; index <= 6; index += 1) {
        const angle = Math.PI * index / 6
        string.push({ out: 0.014 + Math.cos(angle) * 0.005, h: Math.sin(angle) * 0.005 - 0.001 })
    }
    brass.push(sweepRectangleProfile({ halfWidth: nameWidth / 2, halfHeight: nameHeight / 2, points: string })
        .translate(panel.position[0], panel.position[1], endPanels.frontZ))
    for (const x of endPanels.xs) {
        brass.push(sweepRectangleProfile({ halfWidth: panelWidth / 2 + 0.026, halfHeight: panelHeight / 2 + 0.026, points: string.map(point => ({ ...point, out: point.out - 0.012 })) })
            .translate(x, endPanels.y, endPanels.frontZ))
    }
    const result = { wood: mergeFixtureParts(wood), brass: mergeFixtureParts(brass) }
    result.wood.userData.museumFixture = 'desk-detail'
    result.brass.userData.museumFixture = 'desk-detail'
    return result
}

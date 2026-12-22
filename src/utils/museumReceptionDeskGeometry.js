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

function tintWood(geometry, color) {
    return paintDark(geometry, color)
}

function paintDark(geometry, color = '#1c1512') {
    const tint = new THREE.Color(color)
    const count = geometry.getAttribute('position').count
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).map((_, index) => [tint.r, tint.g, tint.b][index % 3]), 3))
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
    // A row of dentils under the cornice, and a reeded pilaster either side of
    // the name panel between brass blocks.
    const dentil = new THREE.BoxGeometry(0.032, 0.026, 0.02)
    const dentils = 34
    for (let index = -dentils; index <= dentils; index += 1) wood.push(tintWood(dentil.clone(), '#f2e2cc').translate(index * 0.0615, cornice.bottomY - 0.012, endPanels.frontZ + 0.009))
    wood.push(tintWood(new THREE.BoxGeometry(4.28, 0.008, 0.012), '#e0cdb6').translate(0, cornice.bottomY - 0.03, endPanels.frontZ + 0.005))
    const [columnBottom, columnTop] = [endPanels.y - panelHeight / 2 - 0.02, endPanels.y + panelHeight / 2 + 0.02]
    for (const side of [-1, 1]) {
        const x = side * (panel.size[0] / 2 + 0.047)
        for (const reed of [-1, 0, 1]) {
            wood.push(tintWood(new THREE.CylinderGeometry(0.0115, 0.0115, columnTop - columnBottom, 8, 1, true).toNonIndexed(), '#efdcc4')
                .translate(x + reed * 0.023, (columnTop + columnBottom) / 2, endPanels.frontZ + 0.004))
        }
        for (const y of [columnBottom, columnTop]) {
            brass.push(new THREE.BoxGeometry(0.084, 0.026, 0.034).translate(x, y, endPanels.frontZ + 0.012))
            brass.push(new THREE.SphereGeometry(0.012, 10, 6).scale(1, 1, 0.7).translate(x, y, endPanels.frontZ + 0.03))
        }
    }
    // A brass foot rail on turned brackets along the visitors' side.
    const railZ = endPanels.frontZ + 0.05
    const railY = plinthBead.y + 0.036
    brass.push(new THREE.CylinderGeometry(0.017, 0.017, 3.36, 12).rotateZ(Math.PI / 2).translate(0, railY, railZ))
    for (const x of [-1.68, 1.68]) brass.push(new THREE.SphereGeometry(0.027, 12, 8).translate(x, railY, railZ))
    for (const x of [-1.5, -0.75, 0, 0.75, 1.5]) {
        brass.push(new THREE.CylinderGeometry(0.01, 0.014, 0.05, 8).rotateX(Math.PI / 2).translate(x, railY, endPanels.frontZ + 0.024))
        brass.push(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 12).rotateZ(Math.PI / 2).translate(x, railY, railZ))
        brass.push(new THREE.CylinderGeometry(0.03, 0.034, 0.01, 12).rotateX(Math.PI / 2).translate(x, railY, endPanels.frontZ + 0.006))
    }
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
    // The staff side: two drawer pedestals either side of a pair of cupboard
    // doors, each a fielded panel in a cock bead, with brass bail pulls and
    // escutcheons. Mirrored onto the back face, seated 1 mm into it.
    const backZ = -endPanels.frontZ
    const backPanel = (x, y, width, height) => {
        const shape = new THREE.Shape()
        const inset = Math.min(0.03, width * 0.12, height * 0.14)
        shape.moveTo(-width / 2 + inset, -height / 2 + inset)
        shape.lineTo(width / 2 - inset, -height / 2 + inset)
        shape.lineTo(width / 2 - inset, height / 2 - inset)
        shape.lineTo(-width / 2 + inset, height / 2 - inset)
        shape.closePath()
        const raised = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.007, bevelSize: Math.min(0.02, inset * 0.8), bevelSegments: 1 })
        wood.push(raised.rotateY(Math.PI).translate(x, y, backZ - 0.007))
        wood.push(sweepRectangleProfile({ halfWidth: width / 2, halfHeight: height / 2, points: [
            { out: 0.01, h: -0.001, color: '#b39b83' }, { out: 0.01, h: 0.004, color: '#e2cfb8' }, { out: 0.005, h: 0.009, color: '#efdec8' },
            { out: 0, h: 0.004, color: '#c8b29a' }, { out: 0, h: -0.001 },
        ] }).rotateY(Math.PI).translate(x, y, backZ))
    }
    const pull = (x, y) => {
        // A bail handle: a bar on two posts, proud of the drawer front.
        const bar = new THREE.CylinderGeometry(0.006, 0.006, 0.1, 8).rotateZ(Math.PI / 2).translate(x, y - 0.012, backZ - 0.038)
        brass.push(bar)
        for (const side of [-1, 1]) {
            brass.push(new THREE.CylinderGeometry(0.006, 0.008, 0.032, 8).rotateX(Math.PI / 2).translate(x + side * 0.045, y, backZ - 0.022))
            brass.push(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 10).rotateX(Math.PI / 2).translate(x + side * 0.045, y, backZ - 0.012))
        }
    }
    const pedestalWidth = 0.8
    const drawerHeight = 0.19
    for (const side of [-1, 1]) {
        const x = side * 1.2
        for (const level of [-1, 0, 1]) {
            const y = level * (drawerHeight + 0.022)
            backPanel(x, y, pedestalWidth, drawerHeight)
            pull(x, y - 0.014)
            // A card frame over each pull, and a shadow line under the drawer.
            for (const [dx, dy, w, h] of [[0, 0.019, 0.11, 0.004], [0, -0.019, 0.11, 0.004], [-0.053, 0, 0.004, 0.042], [0.053, 0, 0.004, 0.042]]) {
                brass.push(new THREE.BoxGeometry(w, h, 0.005).translate(x + dx, y + 0.05 + dy, backZ - 0.0155))
            }
            wood.push(paintDark(new THREE.BoxGeometry(0.1, 0.034, 0.002).translate(x, y + 0.05, backZ - 0.0145), '#fff2d8'))
            wood.push(paintDark(new THREE.BoxGeometry(pedestalWidth + 0.02, 0.007, 0.004).translate(x, y - drawerHeight / 2 - 0.0125, backZ - 0.001)))
        }
        // A cupboard door either side of the centre stile.
        const doorX = side * 0.34
        backPanel(doorX, 0, 0.64, 0.61)
        brass.push(new THREE.SphereGeometry(0.016, 10, 6).translate(side * 0.07, 0.02, backZ - 0.03))
        brass.push(new THREE.CylinderGeometry(0.008, 0.012, 0.022, 8).rotateX(Math.PI / 2).translate(side * 0.07, 0.02, backZ - 0.012))
    }
    // A keyhole escutcheon on the meeting stile, with its dark keyway.
    brass.push(new THREE.BoxGeometry(0.03, 0.06, 0.004).translate(0, 0.1, backZ - 0.012))
    wood.push(paintDark(new THREE.BoxGeometry(0.006, 0.022, 0.004).translate(0, 0.1, backZ - 0.0145)))
    const result = { wood: mergeFixtureParts(wood), brass: mergeFixtureParts(brass) }
    result.wood.userData.museumFixture = 'desk-detail'
    result.brass.userData.museumFixture = 'desk-detail'
    return result
}

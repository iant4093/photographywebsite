import * as THREE from 'three'
import { MUSEUM_VAULT } from '../../utils/museumLayout'
import { museumVaultColumnAngles } from '../../utils/museumMoldings'

// The hall's vault, painted: every coffer a deep blue-green field between
// its plaster ribs, with gilt fillets, a scroll in each corner, a sunburst
// round the rosette and a scatter of small stars. One draw for all of them.
const SIZE = 512
let painting = null
export function museumVaultPainting() {
    if (painting) return painting
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    const context = canvas.getContext('2d')
    const gold = '#d8ab5a'
    const field = context.createRadialGradient(SIZE / 2, SIZE / 2, 20, SIZE / 2, SIZE / 2, SIZE * 0.62)
    field.addColorStop(0, '#3d6a72')
    field.addColorStop(0.6, '#2a4f5a')
    field.addColorStop(1, '#1d3a46')
    context.fillStyle = field
    context.fillRect(0, 0, SIZE, SIZE)
    // Distemper, brushed on by hand: faint strokes and a little age.
    let seed = 7
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    for (let index = 0; index < 900; index += 1) {
        context.fillStyle = random() < 0.5 ? 'rgba(190,220,215,0.035)' : 'rgba(5,18,26,0.06)'
        context.fillRect(random() * SIZE, random() * SIZE, 20 + random() * 60, 1 + random() * 3)
    }
    const quarter = draw => {
        for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
            context.save()
            context.translate(SIZE / 2, SIZE / 2)
            context.scale(x, y)
            context.translate(-SIZE / 2, -SIZE / 2)
            draw()
            context.restore()
        }
    }
    const leaf = (x, y, angle, length, wide) => {
        context.save()
        context.translate(x, y)
        context.rotate(angle)
        context.beginPath()
        context.moveTo(0, 0)
        context.quadraticCurveTo(length * 0.4, -wide, length, 0)
        context.quadraticCurveTo(length * 0.4, wide, 0, 0)
        context.fill()
        context.restore()
    }
    // Fillets: a broad gilt band, a fine line inside it, a row of beads between.
    context.strokeStyle = gold
    context.lineWidth = 11
    context.strokeRect(10, 10, SIZE - 20, SIZE - 20)
    context.lineWidth = 3
    context.strokeRect(38, 38, SIZE - 76, SIZE - 76)
    context.fillStyle = '#e8c883'
    for (let at = 34; at < SIZE - 20; at += 16.9) for (const [x, y] of [[at, 26], [at, SIZE - 26], [26, at], [SIZE - 26, at]]) {
        context.beginPath(); context.arc(x, y, 3.4, 0, Math.PI * 2); context.fill()
    }
    // A leafy scroll curling out of each corner.
    quarter(() => {
        context.strokeStyle = gold
        context.lineWidth = 5
        context.lineCap = 'round'
        for (const [a, b, c, d] of [[[50, 50], [70, 150], [150, 168], [138, 112]], [[50, 50], [150, 70], [168, 150], [112, 138]]]) {
            context.beginPath(); context.moveTo(...a); context.bezierCurveTo(...b, ...c, ...d); context.stroke()
        }
        context.fillStyle = gold
        for (const [x, y, angle, length] of [[62, 92, 1.9, 34], [92, 62, -0.35, 34], [84, 128, 2.5, 38], [128, 84, -0.95, 38], [112, 140, 1.2, 34], [140, 112, 0.35, 34], [58, 58, 0.785, 78]]) leaf(x, y, angle, length, 9)
    })
    // The sunburst behind the rosette, and stars in the open field.
    context.save()
    context.translate(SIZE / 2, SIZE / 2)
    for (let ray = 0; ray < 32; ray += 1) {
        context.fillStyle = ray % 2 ? '#b98a44' : '#e2b968'
        leaf(0, 0, ray / 32 * Math.PI * 2, ray % 2 ? 84 : 112, ray % 2 ? 5 : 7)
    }
    context.strokeStyle = gold
    context.lineWidth = 4
    context.beginPath(); context.arc(0, 0, 62, 0, Math.PI * 2); context.stroke()
    context.restore()
    context.fillStyle = '#e8c883'
    quarter(() => {
        for (const [x, y, size] of [[SIZE / 2, 86, 10], [86, SIZE / 2, 10], [190, 108, 6], [108, 190, 6], [172, 176, 7]]) for (let point = 0; point < 4; point += 1) leaf(x, y, point * Math.PI / 2, size * 1.5, size * 0.3)
    })
    painting = new THREE.CanvasTexture(canvas)
    painting.colorSpace = THREE.SRGBColorSpace
    painting.anisotropy = 8
    return painting
}

// One coffer's field, bent to the vault: a metre long along the hall, its
// middle at the origin with +y out of the vault (museumHallMoldingLayout's rosettes).
export function createMuseumVaultPanelGeometry(share = 0.86, lift = 0.012) {
    const angles = museumVaultColumnAngles()
    const half = (angles[1] - angles[0]) / 2 * share
    const geometry = new THREE.PlaneGeometry(1, 1, 8, 1)
    const position = geometry.getAttribute('position')
    const normal = geometry.getAttribute('normal')
    const radius = MUSEUM_VAULT.radius - lift
    for (let index = 0; index < position.count; index += 1) {
        const turn = position.getX(index) * 2 * half
        position.setXYZ(index, Math.sin(turn) * radius, Math.cos(turn) * radius - MUSEUM_VAULT.radius, position.getY(index))
        normal.setXYZ(index, -Math.sin(turn), -Math.cos(turn), 0)
    }
    return geometry
}

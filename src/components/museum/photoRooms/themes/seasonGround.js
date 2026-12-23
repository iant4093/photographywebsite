import * as THREE from 'three'
import { seeded } from '../kit'
import { prebuilt } from './roomPrebuild'

// What lies on the ground in the other seasons, with the snow's own machinery
// (snowDrifts.js): a carpet of fallen leaves, petals or tundra moss is a
// snowField with a `cover`, in the snow's shader, wearing one of these
// pictures. Their alpha is how soon each leaf falls (1 the first): a leaf
// shows once enough lie there, so a carpet thins leaf by leaf to bare ground.

const SIZE = 512
// Metres a picture covers.
const ACROSS = { petals: 1.5, leaves: 2.6, tundra: 3.2, moss: 1.8, clover: 2.2 }

const leafShape = (context, kind, size) => {
    context.beginPath()
    if (kind === 'petal') {
        context.moveTo(0, size * 0.5)
        context.bezierCurveTo(-size * 0.55, size * 0.1, -size * 0.4, -size * 0.55, -size * 0.08, -size * 0.45)
        context.lineTo(0, -size * 0.32)
        context.lineTo(size * 0.08, -size * 0.45)
        context.bezierCurveTo(size * 0.4, -size * 0.55, size * 0.55, size * 0.1, 0, size * 0.5)
    } else if (kind === 'maple') {
        for (let point = 0; point < 10; point += 1) {
            const angle = -Math.PI / 2 + (point / 10) * Math.PI * 2
            const reach = size * (point % 2 ? 0.2 : [0.62, 0.5, 0.36, 0.36, 0.5][point / 2])
            context.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach)
        }
    } else if (kind === 'blade') context.ellipse(0, 0, size * 0.1, size * 0.55, 0, 0, Math.PI * 2)
    else if (kind === 'round') context.ellipse(0, 0, size * 0.32, size * 0.28, 0, 0, Math.PI * 2)
    else context.ellipse(0, 0, size * 0.24, size * 0.5, 0, 0, Math.PI * 2)
    context.closePath()
}

// Layers from the oldest, darkest and last to go bare, up to the few that fell first: { kind, colours, count, size, shade }.
function carpet(key, base, layers) {
    return prebuilt(`carpet:${key}`, () => {
        const canvases = [0, 1].map(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE; return canvas })
        const [paint, rank] = canvases.map(canvas => canvas.getContext('2d', { willReadFrequently: true }))
        if (!paint) return null
        const random = seeded(909)
        paint.fillStyle = base
        paint.fillRect(0, 0, SIZE, SIZE)
        rank.fillStyle = 'rgb(20,20,20)'
        rank.fillRect(0, 0, SIZE, SIZE)
        const total = layers.reduce((sum, { count }) => sum + count, 0)
        let done = 0
        for (const { kind, colours, count, size, shade = 0.35 } of layers) for (let index = 0; index < count; index += 1) {
            const [x, y, angle, wide] = [random() * SIZE, random() * SIZE, random() * Math.PI * 2, size * (0.75 + random() * 0.5)]
            const colour = colours[Math.floor(random() * colours.length)]
            const first = Math.round(38 + 212 * Math.min(1, (done / total) ** 1.15))
            done += 1
            for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
                if (x + dx < -wide || x + dx > SIZE + wide || y + dy < -wide || y + dy > SIZE + wide) continue
                paint.save()
                paint.translate(x + dx, y + dy)
                paint.rotate(angle)
                // Its shade on what it lies on, then the leaf with a lit half and a rib.
                paint.save(); paint.translate(1.5, 2.5); paint.fillStyle = `rgba(0,0,0,${shade})`; leafShape(paint, kind, wide * 1.06); paint.fill(); paint.restore()
                paint.fillStyle = colour
                leafShape(paint, kind, wide)
                paint.fill()
                paint.save(); paint.clip(); paint.fillStyle = 'rgba(255,255,255,0.16)'; paint.fillRect(0, -wide, wide, wide * 2)
                paint.strokeStyle = 'rgba(40,10,0,0.28)'; paint.lineWidth = Math.max(0.7, wide * 0.035); paint.beginPath(); paint.moveTo(0, -wide * 0.6); paint.lineTo(0, wide * 0.6); paint.stroke(); paint.restore()
                paint.restore()
                rank.save(); rank.translate(x + dx, y + dy); rank.rotate(angle); rank.fillStyle = `rgb(${first},${first},${first})`; leafShape(rank, kind, wide); rank.fill(); rank.restore()
            }
        }
        const pixels = paint.getImageData(0, 0, SIZE, SIZE)
        const ranks = rank.getImageData(0, 0, SIZE, SIZE).data
        const data = new Uint8Array(pixels.data)
        for (let index = 3; index < data.length; index += 4) data[index] = ranks[index - 3]
        const texture = new THREE.DataTexture(data, SIZE, SIZE)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping
        texture.minFilter = THREE.LinearMipmapLinearFilter
        texture.magFilter = THREE.LinearFilter
        texture.generateMipmaps = true
        texture.anisotropy = 8
        texture.repeat.setScalar(1 / ACROSS[key.split('-')[0]])
        texture.needsUpdate = true
        return texture
    })
}

export const petalCarpet = () => carpet('petals-pink', '#d98aa6', [
    { kind: 'petal', colours: ['#e79ab6', '#dc86a6', '#eeaac2'], count: 900, size: 17 }, { kind: 'petal', colours: ['#f7bcd0', '#f4a8c2', '#ffd0de'], count: 800, size: 19 },
    { kind: 'petal', colours: ['#ffdbe6', '#ffeaf0', '#fbc4d6', '#ffffff'], count: 420, size: 21 }])
export const leafCarpet = () => carpet('leaves-maple', '#5a2c14', [
    { kind: 'oval', colours: ['#7a3c18', '#6a3214', '#8a4a1c', '#5a3a1a'], count: 420, size: 38 }, { kind: 'maple', colours: ['#c8501c', '#a8341a', '#d8781e', '#b8641c'], count: 260, size: 50 },
    { kind: 'maple', colours: ['#e8861e', '#d8401c', '#f0b02c', '#c8281c', '#e06a1a'], count: 190, size: 54 }, { kind: 'oval', colours: ['#f0c040', '#e89a28', '#d85a1c'], count: 70, size: 36 }])
export const tundraCarpet = () => carpet('tundra-summer', '#4a5a2a', [
    { kind: 'round', colours: ['#55702e', '#6a8236', '#4a6228', '#7a8c40'], count: 900, size: 30, shade: 0.25 }, { kind: 'blade', colours: ['#7ea040', '#92b04c', '#5f8434', '#a8b858'], count: 700, size: 40, shade: 0.2 },
    { kind: 'round', colours: ['#b8b070', '#c8c49a', '#8a9a58', '#a84a2c', '#c86a34'], count: 260, size: 24, shade: 0.25 }, { kind: 'round', colours: ['#ffffff', '#f2d24a', '#d86ac0', '#8a7af0', '#f4a0c8'], count: 130, size: 13, shade: 0.3 }])
// Bearberry and dwarf birch turned scarlet, gold sedge between them.
export const tundraAutumnCarpet = () => carpet('tundra-autumn', '#4a2418', [
    { kind: 'round', colours: ['#8a2a1c', '#a8361e', '#6e2418', '#b8481f'], count: 900, size: 30, shade: 0.28 }, { kind: 'blade', colours: ['#d89a34', '#c07c28', '#e8b84a', '#8a5a24'], count: 520, size: 40, shade: 0.22 },
    { kind: 'round', colours: ['#d8321e', '#e8501c', '#f0801e', '#c01c20'], count: 460, size: 24, shade: 0.28 }, { kind: 'round', colours: ['#f4e8d0', '#ffc83a', '#5a1420'], count: 90, size: 12, shade: 0.3 }])
// The first green, and purple saxifrage and crocuses all through it.
export const tundraSpringCarpet = () => carpet('tundra-spring', '#5a5a38', [
    { kind: 'round', colours: ['#6a6e3c', '#7c7c48', '#5a6434', '#8a8456'], count: 900, size: 30, shade: 0.25 }, { kind: 'blade', colours: ['#8aa848', '#a0b858', '#74903c', '#b8c070'], count: 560, size: 38, shade: 0.2 },
    { kind: 'petal', colours: ['#a85ad8', '#c078ea', '#8a4ac8', '#e0a0f4', '#ffffff'], count: 380, size: 20, shade: 0.3 }, { kind: 'round', colours: ['#ffd84a', '#ffb02a'], count: 90, size: 9, shade: 0.25 }])
export const cloverCarpet = () => carpet('clover-green', '#33521f', [
    { kind: 'round', colours: ['#3f6a26', '#4c7a2c', '#38601f'], count: 900, size: 26, shade: 0.28 }, { kind: 'blade', colours: ['#5f9434', '#6ea63e', '#4a7c2a'], count: 520, size: 38, shade: 0.25 },
    { kind: 'round', colours: ['#6aa03c', '#7ab04a', '#58902f'], count: 420, size: 22, shade: 0.28 }, { kind: 'round', colours: ['#ffffff', '#f6e25a', '#f4f0ff'], count: 90, size: 12, shade: 0.3 }])

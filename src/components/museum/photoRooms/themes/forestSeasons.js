import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { museumSeason } from '../../../../utils/museumDaylight'
import { paintedTexture } from '../kit'
import { boughTexture } from './treeCards'

// The outdoor rooms through the year. A crown is a colour over a pale copy of
// the leaf picture, so one oak can turn gold beside a scarlet one, or stand in
// blossom, and every tree still shares one material and one draw.

// Fixed for the visit, like `useSeason` (rooms are partly built before they are entered).
export const SEASON = museumSeason()
export const seasonKey = () => SEASON.season

// A painted cut-out in greys (its shading kept, its colour gone), for instance
// colours to dye. `keep`: the strip at the foot (the bark) that stays as painted.
export function paleTexture(key, source, { keep = 0, lift = 1 } = {}) {
    const original = source.userData.canvas
    return paintedTexture(`${key}-pale`, original.width, (context, size) => {
        context.drawImage(original, 0, 0)
        const rows = Math.round(size * (1 - keep))
        const picture = context.getImageData(0, 0, size, rows)
        const { data } = picture
        let brightest = 1
        for (let index = 0; index < data.length; index += 4) if (data[index + 3] > 128) brightest = Math.max(brightest, data[index + 1])
        for (let index = 0; index < data.length; index += 4) {
            const tone = Math.min(255, 246 * lift * (0.12 + 0.88 * Math.pow(data[index + 1] / brightest, 0.75)))
            data[index] = data[index + 1] = data[index + 2] = tone
        }
        context.putImageData(picture, 0, 0)
    }, { repeat: source.repeat.toArray() })
}

// A cut-out picture of leaves with snow lying along the upper edge of each, `deep` pixels of it.
export function ladenTexture(key, source, deep = 6) {
    const original = source.userData.canvas
    return paintedTexture(`${key}-laden`, original.width, (context, size) => {
        context.drawImage(original, 0, 0)
        const rim = document.createElement('canvas')
        rim.width = rim.height = size
        const layer = rim.getContext('2d')
        layer.drawImage(original, 0, 0)
        layer.globalCompositeOperation = 'source-in'
        layer.fillStyle = '#f4f8ff'
        layer.fillRect(0, 0, size, size)
        layer.globalCompositeOperation = 'destination-out'
        layer.drawImage(original, 0, deep)
        // Hanging a little over the leaf's edge, so that it shows from far off too.
        context.drawImage(rim, 0, 1)
        context.drawImage(rim, 0, -deep * 0.5)
    }, { repeat: source.repeat.toArray() })
}

// A fir's bough that has been brushed down to be dressed: green, with snow only along its twigs.
export const dressedBough = () => ladenTexture('dressed-bough', boughTexture(), 5)

// What each tree of a wood wears: [main colour, the colour it is turning to or
// opening from, how much it lights up
// even in shade (blossom and snow do)], most common first. No entry (summer) keeps the painted greens.
export const CROWNS = {
    spring: [['#9ccb3c', '#c3df5c'], ['#ff9cc2', '#ffd6e6', 0.5], ['#86bd3a', '#b4d950'], ['#a9cf46', '#d6e67a'], ['#fff2f4', '#ffc4d8', 0.5], ['#93c840', '#bfdc55']],
    autumn: [['#f0a81c', '#ffcf3a'], ['#d8481a', '#f08a26'], ['#e07c18', '#f6b42c'], ['#b32a18', '#e2601c'], ['#c99a22', '#8f9a2c'], ['#e8931a', '#d2521a']],
    winter: [['#e6eef6', '#ffffff', 0.7], ['#d6e2ee', '#f4f8fc', 0.6]],
}
export const crownFor = (index, season = SEASON.season) => {
    const list = CROWNS[season]
    return list ? list[((index * 5) % list.length + list.length) % list.length] : null
}

// What such a wood sheds, the nth of it: petals in spring, turned leaves, old snow.
export const shedBy = index => {
    const [main, other] = SEASON.blossom ? CROWNS.spring[index % 3 ? 1 : 4] : crownFor(index)
    return index % 2 ? other : main
}

// `color` was worked out for the painted greens: keep how bright it is (sun, shade, depth) and dye it.
const a = new THREE.Color()
const b = new THREE.Color()
export function dye(color, [main, turning, glow = 0], mixed, gain = 0.72) {
    const bright = THREE.MathUtils.lerp((color.r * 0.3 + color.g * 0.6 + color.b * 0.1) * gain, 1.15, glow)
    return color.copy(a.set(main)).lerp(b.set(turning), mixed).multiplyScalar(bright)
}

// Snow lying on a ball of leaves: white on top, the dark leaf showing below.
export function snowLaden(geometry, leaf = [0.17, 0.2, 0.13]) {
    const laden = geometry.clone()
    const position = laden.getAttribute('position')
    const colours = laden.getAttribute('color')
    for (let index = 0; index < position.count; index += 1) {
        const shade = colours.getX(index)
        // Uneven, so the snow line is torn rather than a level cut.
        const lying = THREE.MathUtils.smoothstep(position.getY(index) + 0.16 * Math.sin(position.getX(index) * 7 + position.getZ(index) * 5), -0.18, 0.34)
        const white = 0.75 + 0.35 * shade
        colours.setXYZ(index, ...leaf.map((tone, channel) => THREE.MathUtils.lerp(tone * shade * 1.6, white * [0.93, 0.97, 1.04][channel], lying)))
    }
    return laden
}

// Clumps of fallen leaves (or old snow) lying flat, cut from the same picture
// as the plants they are merged with: `items` are { x, z, y, size, turn, colour }.
export function fallenClumps(items) {
    const parts = items.map(({ x, z, y = 0.018, size, turn = 0, colour }) => {
        const card = new THREE.PlaneGeometry(size, size * 0.8).rotateX(-Math.PI / 2).rotateY(turn).translate(x, y, z).toNonIndexed()
        const uv = card.getAttribute('uv')
        // Above the picture's strip of bark.
        for (let corner = 0; corner < uv.count; corner += 1) uv.setY(corner, 0.12 + uv.getY(corner) * 0.86)
        a.set(colour)
        card.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: uv.count }, () => [a.r, a.g, a.b]).flat(), 3))
        return card
    })
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}

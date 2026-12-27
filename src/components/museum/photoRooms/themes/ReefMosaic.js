import { paintedTexture } from '../kit'

// The great floor mosaic of the Reef Dome: an octopus in a ring of waves,
// laid in thousands of small tiles, worn, faded and half given back to the sand.

const TAU = Math.PI * 2

// The picture itself, drawn plainly; the tiles take their colours from it.
function cartoon(context, size) {
    const c = size / 2
    const disc = (r, colour) => { context.fillStyle = colour; context.beginPath(); context.arc(c, c, r * size, 0, TAU); context.fill() }
    disc(0.49, '#c08a3c'); disc(0.465, '#143f52'); disc(0.4, '#e6d8b4'); disc(0.385, '#1c6f7c')
    // Curling breakers all round the border.
    context.lineCap = context.lineJoin = 'round'
    for (let wave = 0; wave < 20; wave += 1) {
        context.save()
        context.translate(c, c)
        context.rotate(wave / 20 * TAU)
        context.translate(0, -0.427 * size)
        context.strokeStyle = '#eee4c6'
        context.lineWidth = size * 0.012
        context.beginPath()
        for (let step = 0; step <= 26; step += 1) {
            const a = step / 26 * 4.6
            const r = size * 0.024 * (1 - step / 34)
            context.lineTo(Math.cos(a + 0.6) * r, Math.sin(a + 0.6) * r)
        }
        context.stroke()
        context.beginPath(); context.moveTo(-size * 0.066, size * 0.022); context.quadraticCurveTo(-size * 0.02, size * 0.034, size * 0.021, size * 0.012); context.stroke()
        context.restore()
    }
    // Paler water about the middle, and little fish.
    const water = context.createRadialGradient(c, c, 0, c, c, 0.385 * size)
    water.addColorStop(0, 'rgba(120,214,204,0.95)'); water.addColorStop(0.6, 'rgba(64,160,164,0.6)'); water.addColorStop(1, 'rgba(20,90,110,0)')
    context.fillStyle = water
    context.beginPath(); context.arc(c, c, 0.385 * size, 0, TAU); context.fill()
    for (const [angle, away, colour] of [[0.4, 0.34, '#f0c050'], [2.72, 0.335, '#f0c050'], [4.25, 0.34, '#f4ead0'], [5.2, 0.335, '#f0c050']]) {
        context.save()
        context.translate(c + Math.cos(angle) * away * size, c + Math.sin(angle) * away * size)
        context.rotate(angle + Math.PI / 2)
        context.fillStyle = colour
        context.beginPath(); context.ellipse(0, 0, size * 0.032, size * 0.015, 0, 0, TAU); context.fill()
        context.beginPath(); context.moveTo(-size * 0.024, 0); context.lineTo(-size * 0.05, -size * 0.017); context.lineTo(-size * 0.05, size * 0.017); context.fill()
        context.restore()
    }
    // Eight arms, tapering as they coil, each with its row of suckers.
    const mouth = c + 0.03 * size
    for (let arm = 0; arm < 8; arm += 1) {
        const way = (arm + 0.5) / 8 * TAU + Math.PI / 2
        const turn = arm % 2 ? 1 : -1
        for (let pass = 0; pass < 2; pass += 1) {
            let [x, y, heading] = [c + Math.cos(way) * 0.05 * size, mouth + Math.sin(way) * 0.05 * size, way]
            for (let step = 0; step < 90; step += 1) {
                const t = step / 90
                const thick = size * 0.034 * (1 - t) ** 0.8 + size * 0.006
                if (pass === 0) {
                    context.fillStyle = t < 0.5 ? '#c8401f' : '#d85a28'
                    context.beginPath(); context.arc(x, y, thick, 0, TAU); context.fill()
                } else if (step % 7 === 3 && t < 0.86) {
                    context.fillStyle = '#ffd9a6'
                    context.beginPath(); context.arc(x + Math.cos(heading + turn * 1.57) * thick * 0.5, y + Math.sin(heading + turn * 1.57) * thick * 0.5, thick * 0.3 + size * 0.002, 0, TAU); context.fill()
                }
                heading += turn * (Math.sin(t * 5) * -0.03 + t * t * 0.17)
                x += Math.cos(heading) * size * 0.0052
                y += Math.sin(heading) * size * 0.0052
            }
        }
    }
    // The mantle leaning back over the arms, and its eyes.
    context.fillStyle = '#a82c18'
    context.beginPath(); context.ellipse(c, c - 0.085 * size, 0.098 * size, 0.13 * size, 0, 0, TAU); context.fill()
    context.fillStyle = '#e0602c'
    context.beginPath(); context.ellipse(c - 0.012 * size, c - 0.105 * size, 0.07 * size, 0.092 * size, 0, 0, TAU); context.fill()
    for (const [x, y, r] of [[-0.03, -0.15, 0.012], [0.02, -0.17, 0.009], [0.035, -0.13, 0.013], [-0.045, -0.1, 0.01], [0.01, -0.115, 0.008]]) {
        context.fillStyle = '#ffc27a'; context.beginPath(); context.arc(c + x * size, c + y * size, r * size, 0, TAU); context.fill()
    }
    for (const side of [-1, 1]) {
        const x = c + side * 0.055 * size
        const y = c + 0.012 * size
        for (const [r, colour] of [[0.031, '#ffe9bc'], [0.021, '#e8a020']]) { context.fillStyle = colour; context.beginPath(); context.arc(x, y, r * size, 0, TAU); context.fill() }
        context.fillStyle = '#10181c'; context.beginPath(); context.ellipse(x, y, 0.02 * size, 0.008 * size, 0, 0, TAU); context.fill()
    }
}

export const octopusMosaicTexture = () => paintedTexture('reef-octopus-mosaic', 1024, (context, size, random) => {
    const plan = document.createElement('canvas')
    plan.width = plan.height = size / 2
    // (Read right after: painted over on the graphics side, the page stood still for a
    // fifth of a second until it came back.)
    const sketch = plan.getContext('2d', { willReadFrequently: true })
    cartoon(sketch, plan.width)
    const { data } = sketch.getImageData(0, 0, plan.width, plan.height)
    context.clearRect(0, 0, size, size)
    // Where sand has drifted over it, mostly in from the rim.
    const drifts = Array.from({ length: 9 }, () => {
        const a = random() * TAU
        const away = 0.44 + random() * 0.08
        return [0.5 + Math.cos(a) * away, 0.5 + Math.sin(a) * away, 0.03 + random() * 0.055, 0.6 + random() * 0.6]
    })
    const buried = (u, v) => drifts.some(([x, y, r, flat]) => Math.hypot((u - x) * flat, v - y) < r * (0.8 + 0.4 * random()))
    // Mortar under everything that is still there, then the tiles row by row.
    const tile = 9
    for (const mortar of [true, false]) for (let y = 0; y < size; y += tile) for (let x = 0; x < size; x += tile) {
        const u = (x + tile / 2) / size
        const v = (y + tile / 2) / size
        if (Math.hypot(u - 0.5, v - 0.5) > 0.487) continue
        if (mortar) {
            if (buried(u, v)) continue
            context.fillStyle = '#6f6750'
            context.fillRect(x - 1, y - 1, tile + 2, tile + 2)
            continue
        }
        const at = (Math.floor(v * plan.height) * plan.width + Math.floor(u * plan.width)) * 4
        // Only on mortar; a few have come out.
        if (random() < 0.03 || buried(u, v)) continue
        const shade = 0.95 + random() * 0.45
        const fade = 0.1 + random() * 0.14
        const [r, g, b] = [0, 1, 2].map(k => Math.min(255, data[at + k] * shade * (1 - fade) + 196 * fade))
        context.save()
        context.translate(x + tile / 2, y + tile / 2)
        context.rotate((random() - 0.5) * 0.3)
        context.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`
        context.fillRect(-3.7, -3.7, 7.4, 7.4)
        context.fillStyle = 'rgba(255,255,255,0.22)'
        context.fillRect(-3.7, -3.7, 7.4, 1.4)
        context.restore()
    }
}, { repeat: [1, 1] })

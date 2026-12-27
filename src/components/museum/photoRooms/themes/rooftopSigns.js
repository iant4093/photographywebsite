import { seeded } from '../kit'
import { rim } from './driveInSigns'
import { signSheet } from './signSheet'

// The rooftop's painted signs and markings, all on one picture (signSheet.js).

// The worn helipad marking on the roof.
const helipad = (context, width) => {
    context.clearRect(0, 0, width, width)
    context.strokeStyle = 'rgba(224,190,70,0.85)'
    context.lineWidth = 22
    context.beginPath(); context.arc(width / 2, width / 2, width / 2 - 20, 0, Math.PI * 2); context.stroke()
    context.fillStyle = 'rgba(232,228,214,0.8)'
    context.fillRect(150, 130, 50, 252)
    context.fillRect(312, 130, 50, 252)
    context.fillRect(150, 232, 212, 48)
    // Scuffed by years of boots and rain.
    context.globalCompositeOperation = 'destination-out'
    const random = seeded(19)
    for (let index = 0; index < 2600; index += 1) {
        context.fillStyle = `rgba(0,0,0,${0.2 + random() * 0.8})`
        const size = 1 + random() * 5
        context.fillRect(random() * width, random() * width, size, size)
    }
    context.globalCompositeOperation = 'source-over'
}

// The sign by the hut's door.
const door = (context, width, height) => {
    context.fillStyle = '#e9e4d6'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#1a1a1a'
    context.lineWidth = 6
    context.strokeRect(6, 6, width - 12, height - 12)
    context.fillStyle = '#c8261c'
    context.fillRect(14, 14, width - 28, 44)
    context.fillStyle = '#ffffff'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.font = 'bold 30px "Trebuchet MS", sans-serif'
    context.fillText('ROOF ACCESS', width / 2, 37)
    context.fillStyle = '#1a1a1a'
    context.font = 'bold 24px "Trebuchet MS", sans-serif'
    context.fillText('KEEP DOOR', width / 2, 88)
    context.fillText('CLOSED', width / 2, 120)
}

// The lounge's rug.
const rug = (context, width, height) => {
    context.fillStyle = '#2c3a44'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#c9b48a'
    context.lineWidth = 8
    context.strokeRect(12, 12, width - 24, height - 24)
    context.lineWidth = 3
    context.strokeRect(26, 26, width - 52, height - 52)
    context.strokeStyle = 'rgba(201,180,138,0.3)'
    context.lineWidth = 2
    for (let x = 36; x < width - 30; x += 16) for (let y = 36; y < height - 30; y += 16) {
        context.beginPath(); context.moveTo(x, y - 4); context.lineTo(x + 4, y); context.lineTo(x, y + 4); context.lineTo(x - 4, y); context.closePath(); context.stroke()
    }
    const random = seeded(3)
    for (let index = 0; index < 1400; index += 1) {
        context.fillStyle = `rgba(0,0,0,${random() * 0.18})`
        context.fillRect(random() * width, random() * height, 2, 2)
    }
}

// The breaker's label.
const breaker = (context, width, height) => {
    context.fillStyle = '#f2c230'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#16140f'
    context.fillRect(8, 8, width - 16, 6)
    context.fillRect(8, height - 14, width - 16, 6)
    // A lightning bolt and what it switches.
    context.beginPath()
    context.moveTo(52, 22); context.lineTo(30, 70); context.lineTo(48, 70); context.lineTo(36, 108); context.lineTo(74, 54); context.lineTo(54, 54); context.lineTo(68, 22)
    context.fill()
    context.font = 'bold 34px "Trebuchet MS", sans-serif'
    context.textBaseline = 'middle'
    context.fillText('ROOF', 92, 46)
    context.fillText('NEON', 92, 86)
}

// An air handler's rating plate.
const plate = (context, width, height) => {
    context.fillStyle = '#d9d6cc'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#1d3d6e'
    context.fillRect(0, 0, width, 30)
    context.fillStyle = '#ffffff'
    context.font = 'bold 22px "Trebuchet MS", sans-serif'
    context.fillText('ROOFTOP UNIT', 12, 22)
    context.fillStyle = '#2a2a2a'
    context.font = '15px "Trebuchet MS", sans-serif'
    ;['MODEL  RTU-48C', 'VOLTS  208-230 / 3PH', 'REFRIG  R-454B', 'SERIAL  0742-1187'].forEach((line, index) => context.fillText(line, 12, 52 + index * 20))
}

// What is stencilled on the crates, and the label stuck to one.
const stencil = (context, width, height) => {
    context.clearRect(0, 0, width, height)
    context.fillStyle = 'rgba(24,20,16,0.82)'
    context.font = 'bold 40px "Courier New", monospace'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('FRAGILE', width / 2, 42)
    // This-way-up arrows.
    for (const x of [width / 2 - 30, width / 2 + 30]) {
        context.fillRect(x - 5, 76, 10, 34)
        context.beginPath(); context.moveTo(x - 16, 80); context.lineTo(x, 64); context.lineTo(x + 16, 80); context.fill()
    }
}
const shipping = (context, width, height) => {
    context.fillStyle = '#e8e0cc'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#2a2622'
    context.font = 'bold 14px "Courier New", monospace'
    context.fillText('PIER 9 FREIGHT', 8, 18)
    context.fillRect(8, 24, width - 16, 2)
    context.font = '11px "Courier New", monospace'
    context.fillText('TO: ROOF / BLDG 4', 8, 40)
    context.fillText('LOT 2217-B  32 KG', 8, 54)
    for (let x = 10; x < width - 10; x += 3) context.fillRect(x, 64, (x * 7) % 3 === 0 ? 2 : 1, 22)
    context.fillStyle = 'rgba(120,90,50,0.25)'
    context.beginPath(); context.arc(width * 0.8, height * 0.7, 18, 0, Math.PI * 2); context.fill()
}

// The lit stairwell under the skylight, its treads down the left and along the far side.
const stairwell = (context, size) => {
    const random = seeded(7)
    const wall = context.createRadialGradient(size * 0.62, size * 0.5, 8, size * 0.5, size * 0.5, size * 0.75)
    wall.addColorStop(0, '#ffe9c0')
    wall.addColorStop(0.35, '#f0b56c')
    wall.addColorStop(1, '#6a3c1c')
    context.fillStyle = wall
    context.fillRect(0, 0, size, size)
    // Treads down the left and along the far side, each deeper in shade.
    for (let step = 0; step < 9; step += 1) {
        const y = size * (0.1 + step * 0.085)
        context.fillStyle = `rgba(${70 + step * 14},${44 + step * 9},${26 + step * 6},0.9)`
        context.fillRect(size * 0.06, y, size * 0.34, size * 0.06)
        context.fillStyle = 'rgba(255,226,170,0.7)'
        context.fillRect(size * 0.06, y, size * 0.34, 2.5)
    }
    for (let step = 0; step < 6; step += 1) {
        const x = size * (0.44 + step * 0.085)
        context.fillStyle = `rgba(${150 - step * 14},${98 - step * 10},${56 - step * 6},0.9)`
        context.fillRect(x, size * 0.72, size * 0.06, size * 0.22)
        context.fillStyle = 'rgba(255,226,170,0.55)'
        context.fillRect(x, size * 0.72, 2.5, size * 0.22)
    }
    context.strokeStyle = '#3a2214'
    context.lineWidth = 5
    context.beginPath(); context.moveTo(size * 0.43, size * 0.06); context.lineTo(size * 0.43, size * 0.69); context.lineTo(size * 0.96, size * 0.69); context.stroke()
    const lamp = context.createRadialGradient(size * 0.7, size * 0.36, 2, size * 0.7, size * 0.36, size * 0.17)
    lamp.addColorStop(0, '#fffdf2')
    lamp.addColorStop(0.3, 'rgba(255,240,200,0.9)')
    lamp.addColorStop(1, 'rgba(255,214,140,0)')
    context.fillStyle = lamp
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 400; index += 1) {
        context.fillStyle = `rgba(40,20,8,${random() * 0.09})`
        context.fillRect(random() * size, random() * size, 2, 2)
    }
}

export const ROOF_SIGNS = signSheet('rooftop-signs', 1024, 704, {
    helipad: [0, 0, 512, 512, helipad],
    door: [520, 0, 256, 160, door],
    rug: [784, 0, 232, 174, rug],
    breaker: [520, 168, 256, 128, breaker],
    plate: [784, 182, 232, 116, plate],
    stencil: [520, 304, 256, 128, stencil],
    shipping: [784, 306, 128, 96, shipping],
    stairwell: [520, 440, 256, 256, stairwell],
    rim: [784, 440, 128, 128, rim],
})

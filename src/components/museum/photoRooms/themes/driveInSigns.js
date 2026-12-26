import { seeded } from '../kit'
import { signSheet } from './signSheet'

// The drive-in's painted signs, all on one picture (signSheet.js); the
// letterboard, which says what is showing, has its own (DriveInTheme.jsx).
const HEADERS = ['HOT DOGS', 'POPCORN', 'COLD DRINKS']

// The poster in the case by the tower's door.
const poster = (context, width, height) => {
    const random = seeded(6)
    const sky = context.createLinearGradient(0, 0, 0, height)
    for (const [at, colour] of [[0, '#12183e'], [0.45, '#4a2a6a'], [0.72, '#d8532e'], [1, '#f6b04a']]) sky.addColorStop(at, colour)
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    for (let star = 0; star < 90; star += 1) {
        context.fillStyle = `rgba(255,244,214,${0.3 + random() * 0.7})`
        context.fillRect(random() * width, random() * height * 0.55, 1.5 + random() * 1.5, 1.5 + random() * 1.5)
    }
    // The planet and its rings.
    context.save()
    context.translate(width * 0.68, height * 0.36)
    const ring = front => {
        context.strokeStyle = 'rgba(255,214,140,0.9)'
        for (const [r, wide] of [[128, 9], [146, 4]]) {
            context.lineWidth = wide
            context.beginPath(); context.ellipse(0, 0, r, r * 0.24, -0.35, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); context.stroke()
        }
    }
    ring(false)
    const ball = context.createRadialGradient(-28, -30, 8, 0, 0, 82)
    ball.addColorStop(0, '#ffe9b0'); ball.addColorStop(0.5, '#e8743a'); ball.addColorStop(1, '#5a1c3a')
    context.fillStyle = ball
    context.beginPath(); context.arc(0, 0, 80, 0, Math.PI * 2); context.fill()
    ring(true)
    context.restore()
    // The rocket, climbing out of the dunes on its flame.
    context.save()
    context.translate(width * 0.3, height * 0.55)
    context.rotate(0.38)
    const flame = context.createLinearGradient(0, 70, 0, 190)
    flame.addColorStop(0, '#fff6d0'); flame.addColorStop(0.4, '#ffb02e'); flame.addColorStop(1, 'rgba(255,90,30,0)')
    context.fillStyle = flame
    context.beginPath(); context.moveTo(-17, 70); context.quadraticCurveTo(-26, 130, 0, 190); context.quadraticCurveTo(26, 130, 17, 70); context.fill()
    context.fillStyle = '#b8261f'
    for (const side of [-1, 1]) { context.beginPath(); context.moveTo(side * 18, 22); context.quadraticCurveTo(side * 50, 50, side * 46, 94); context.lineTo(side * 14, 66); context.fill() }
    const hull = context.createLinearGradient(-26, 0, 26, 0)
    hull.addColorStop(0, '#8d97a8'); hull.addColorStop(0.35, '#ffffff'); hull.addColorStop(1, '#59627a')
    context.fillStyle = hull
    context.beginPath(); context.moveTo(0, -100); context.quadraticCurveTo(34, -30, 20, 74); context.lineTo(-20, 74); context.quadraticCurveTo(-34, -30, 0, -100); context.fill()
    context.fillStyle = '#b8261f'
    context.beginPath(); context.moveTo(0, -100); context.quadraticCurveTo(14, -72, 19, -50); context.lineTo(-19, -50); context.quadraticCurveTo(-14, -72, 0, -100); context.fill()
    context.fillStyle = '#1c2a4a'
    for (const y of [-26, 8]) { context.beginPath(); context.arc(0, y, 9, 0, Math.PI * 2); context.fill() }
    context.restore()
    context.fillStyle = '#2a1420'
    context.beginPath(); context.moveTo(0, height * 0.86)
    for (let x = 0; x <= width; x += 12) context.lineTo(x, height * (0.83 + 0.03 * Math.sin(x * 0.021) + 0.012 * Math.sin(x * 0.07)))
    context.lineTo(width, height); context.lineTo(0, height); context.fill()
    context.textAlign = 'center'
    context.font = 'italic bold 25px Georgia, serif'
    context.fillStyle = '#ffe9c2'
    context.fillText('Coming soon', width / 2, 44)
    context.font = 'bold 60px "Arial Narrow", "Trebuchet MS", sans-serif'
    context.lineWidth = 9
    context.strokeStyle = '#7a1420'
    for (const [line, y] of [['MOON', 102], ['RIDERS', 158]]) { context.strokeText(line, width / 2, y); context.fillStyle = '#ffd84a'; context.fillText(line, width / 2, y) }
    context.font = 'bold 19px "Trebuchet MS", sans-serif'
    context.fillStyle = '#f6d9a0'
    context.fillText('IN BLAZING STARLIGHT COLOUR', width / 2, height - 30)
    context.strokeStyle = '#f5d9a0'
    context.lineWidth = 8
    context.strokeRect(7, 7, width - 14, height - 14)
}

// The signs over the snack bar's three windows, one above another.
const headers = (context, width) => HEADERS.forEach((text, row) => {
    const height = 72
    context.save()
    context.translate(0, row * height)
    context.fillStyle = '#2e6f73'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#f4efe4'
    context.lineWidth = 4
    context.strokeRect(5, 5, width - 10, height - 10)
    context.fillStyle = '#fff4dc'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    let size = 44
    context.font = `bold ${size}px "Trebuchet MS", sans-serif`
    while (context.measureText(text).width > width - 40 && size > 20) {
        size -= 2
        context.font = `bold ${size}px "Trebuchet MS", sans-serif`
    }
    context.fillText(text, width / 2, height / 2 + 2)
    context.restore()
})

// What the marquee's neon name is mounted on, and the entrance's.
const name = (context, width, height) => {
    context.fillStyle = '#0d2a35'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#f6d58a'
    context.lineWidth = 5
    context.strokeRect(7, 7, width - 14, height - 14)
}
const entrance = (context, width, height) => {
    context.fillStyle = '#122a33'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#f6d58a'
    context.lineWidth = 4
    context.strokeRect(5, 5, width - 10, height - 10)
}

// Over the restrooms' two doors.
const restrooms = (context, width, height) => {
    context.fillStyle = '#2e6f73'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#fff4dc'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.font = 'bold 66px "Trebuchet MS", sans-serif'
    ;['GUYS', 'GALS'].forEach((word, index) => context.fillText(word, (index + 0.5) * width / 2, height / 2 + 3))
    context.strokeStyle = '#f4efe4'
    context.lineWidth = 6
    for (const index of [0, 1]) context.strokeRect(index * width / 2 + 8, 8, width / 2 - 16, height - 16)
}

// The menu on the stand's side wall.
const menu = (context, width, height) => {
    context.fillStyle = '#1c1a17'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#ff8a5b'
    context.font = 'bold 30px "Trebuchet MS", sans-serif'
    context.textAlign = 'center'
    context.fillText('MENU', width / 2, 40)
    context.fillRect(30, 52, width - 60, 3)
    context.textAlign = 'left'
    context.font = 'bold 24px "Trebuchet MS", sans-serif'
    ;[['POPCORN', '25¢'], ['HOT DOGS', '35¢'], ['MALTS', '30¢'], ['SODA POP', '10¢'], ['CANDY', '5¢']].forEach(([item, price], index) => {
        context.fillStyle = '#ffe9b8'
        context.fillText(item, 22, 96 + index * 40)
        context.fillStyle = '#ff8a5b'
        context.textAlign = 'right'
        context.fillText(price, width - 22, 96 + index * 40)
        context.textAlign = 'left'
    })
}

// The projection booth, through its window.
const booth = (context, width, height) => {
    const wall = context.createLinearGradient(0, 0, 0, height)
    wall.addColorStop(0, '#6e4c30')
    wall.addColorStop(1, '#24180f')
    context.fillStyle = wall
    context.fillRect(0, 0, width, height)
    const lamp = context.createRadialGradient(200, 64, 0, 200, 64, 90)
    lamp.addColorStop(0, 'rgba(255,236,190,0.95)')
    lamp.addColorStop(1, 'rgba(255,200,120,0)')
    context.fillStyle = lamp
    context.fillRect(0, 0, width, height)
    // The projector: lamp house, body, lens toward the screen, on a pedestal.
    context.fillStyle = '#17120e'
    context.fillRect(176, 40, 46, 70)
    context.fillRect(150, 104, 96, 46)
    context.fillRect(226, 116, 30, 16)
    context.fillRect(188, 150, 26, 50)
    context.fillStyle = 'rgba(255,240,200,0.9)'
    context.fillRect(184, 50, 30, 6)
}

// The popcorn machine's crest.
const popcorn = (context, width, height) => {
    context.fillStyle = '#b8261f'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#ffd54a'
    context.font = 'bold 44px "Trebuchet MS", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('POPCORN', width / 2, height / 2 + 2)
}

// The feed reel's face: five lightening holes, and the wound film behind the flange showing through them.
const reel = (context, size) => {
    const c = size / 2
    const disc = (radius, colour) => { context.fillStyle = colour; context.beginPath(); context.arc(c, c, radius, 0, Math.PI * 2); context.fill() }
    context.clearRect(0, 0, size, size)
    disc(122, '#b9bdc0')
    context.strokeStyle = '#7d8286'
    context.lineWidth = 5
    context.beginPath(); context.arc(c, c, 119, 0, Math.PI * 2); context.stroke()
    context.globalCompositeOperation = 'destination-out'
    for (let hole = 0; hole < 5; hole += 1) {
        const angle = hole / 5 * Math.PI * 2
        context.beginPath(); context.arc(c + Math.cos(angle) * 72, c + Math.sin(angle) * 72, 30, 0, Math.PI * 2); context.fill()
    }
    context.globalCompositeOperation = 'destination-over'
    disc(96, '#3b2a1d')
    context.globalCompositeOperation = 'source-over'
    disc(22, '#55595c')
    disc(8, '#141414')
}

// A speaker's perforated grille.
const grille = (context, size) => {
    context.fillStyle = '#2a2d30'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#0c0d0e'
    for (let y = 4; y < size; y += 8) for (let x = (y / 8) % 2 ? 8 : 4; x < size; x += 8) {
        context.beginPath(); context.arc(x, y, 2.4, 0, Math.PI * 2); context.fill()
    }
}

// A picnic blanket's plaid.
const plaid = (context, size) => {
    context.fillStyle = '#b8322c'
    context.fillRect(0, 0, size, size)
    const step = size / 16
    for (let index = 0; index < 16; index += 1) {
        context.fillStyle = index % 2 ? 'rgba(20,24,40,0.55)' : 'rgba(250,240,220,0.35)'
        context.fillRect(index * step + 2, 0, index % 2 ? 7 : 2.5, size)
        context.fillRect(0, index * step + 2, size, index % 2 ? 7 : 2.5)
    }
}

// The screen's light caught in the cars' glass: soft diagonal bands, as emission.
const sheen = (context, size) => {
    context.fillStyle = '#000000'
    context.fillRect(0, 0, size, size)
    context.filter = 'blur(6px)'
    context.fillStyle = 'rgba(255,255,255,0.55)'
    context.beginPath(); context.moveTo(size * 0.1, size); context.lineTo(size * 0.35, size); context.lineTo(size * 0.75, 0); context.lineTo(size * 0.5, 0); context.fill()
    context.fillStyle = 'rgba(255,255,255,0.3)'
    context.beginPath(); context.moveTo(size * 0.45, size); context.lineTo(size * 0.52, size); context.lineTo(size * 0.92, 0); context.lineTo(size * 0.85, 0); context.fill()
    context.filter = 'none'
}

// How a puddle thins away at its edge: white, less and less of it.
export const rim = (context, size) => {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    for (const [at, alpha] of [[0, 1], [0.4, 0.85], [0.75, 0.376], [1, 0]]) gradient.addColorStop(at, `rgba(255, 255, 255, ${alpha})`)
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
}

export const SIGNS = signSheet('drivein-signs', 1024, 1024, {
    poster: [0, 0, 384, 576, poster],
    headers: [392, 0, 512, 216, headers],
    name: [392, 224, 512, 192, name],
    entrance: [392, 424, 512, 96, entrance],
    restrooms: [392, 528, 512, 128, restrooms],
    menu: [0, 584, 256, 288, menu],
    booth: [264, 664, 256, 200, booth],
    popcorn: [528, 664, 256, 64, popcorn],
    reel: [528, 736, 256, 256, reel],
    plaid: [784, 736, 240, 240, plaid],
    grille: [0, 888, 128, 128, grille],
    sheen: [136, 888, 128, 128, sheen],
    rim: [912, 0, 112, 112, rim],
})

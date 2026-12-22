// The people and the traffic in the street outside (museumStreetView.js),
// painted once: each person from the coat up (their legs and swinging arm are
// worked out in the glass, so they walk smoothly at any pace), and each
// vehicle side on, facing right. Everything is drawn in metres.

const canvas = (width, height) => {
    const element = document.createElement('canvas')
    element.width = width
    element.height = height
    return [element, element.getContext('2d')]
}
export const FOLK_CELL = 2.4
export const CAR_CELL = [5.4, 2.4]
const FOLK_PX = 256
const CAR_PX = [768, 341]

// A pen for one cell: metres right of its middle and up from the ground.
function pen(context, left, bottom, scale) {
    const p = (x, y) => [left + x * scale, bottom - y * scale]
    const trace = points => {
        context.beginPath()
        points.forEach((point, index) => {
            if (point.length === 2) context[index ? 'lineTo' : 'moveTo'](...p(...point))
            else if (point.length === 4) context.quadraticCurveTo(...p(point[0], point[1]), ...p(point[2], point[3]))
            else context.bezierCurveTo(...p(point[0], point[1]), ...p(point[2], point[3]), ...p(point[4], point[5]))
        })
    }
    return {
        p,
        fill(colour, points) { context.fillStyle = colour; trace(points); context.fill() },
        clip(points) { trace(points); context.clip() },
        line(colour, width, points) { context.strokeStyle = colour; context.lineWidth = Math.max(1, width * scale); trace(points); context.stroke() },
        oval(colour, x, y, rx, ry = rx, turn = 0) { context.fillStyle = colour; context.beginPath(); context.ellipse(...p(x, y), rx * scale, ry * scale, -turn, 0, Math.PI * 2); context.fill() },
        box(colour, x, y, w, h) { context.fillStyle = colour; context.fillRect(...p(x, y + h), w * scale, h * scale) },
        down(from, to, stops) {
            const wash = context.createLinearGradient(0, bottom - from * scale, 0, bottom - to * scale)
            stops.forEach(([at, colour]) => wash.addColorStop(at, colour))
            return wash
        },
        write(text, x, y, size, colour, font = 'Georgia, serif') {
            context.fillStyle = colour
            context.font = `700 ${size * scale}px ${font}`
            context.textAlign = 'center'
            context.textBaseline = 'middle'
            context.fillText(text, ...p(x, y))
        },
    }
}

// ------------------------------------------------------------- the people

// What each wears on their legs and arm, per season, as the glass needs them:
// [trousers, sleeve] in the order they are painted.
const WARDROBE = {
    winter: [['#2a2430', '#8c1f2a'], ['#20242c', '#1f2c46'], ['#5a2f4c', '#d8a62c'], ['#3c342a', '#6a4a2c'], ['#2c3a50', '#b2502a'], ['#241f1c', '#1f4a3a']],
    spring: [['#c9a78a', '#d86a86'], ['#4a4e58', '#7a8a9a'], ['#c9a78a', '#f0c040'], ['#6a5c48', '#8a9a6a'], ['#34486a', '#d8d2c4'], ['#7a4a3a', '#3f8f86']],
    summer: [['#d2a184', '#d2a184'], ['#b8a88a', '#e8e4d8'], ['#d8ab90', '#e8604a'], ['#a08a68', '#c8d4dc'], ['#4a6a8c', '#d8a184'], ['#6b4230', '#6b4230']],
    autumn: [['#4a3438', '#b0522c'], ['#2c3038', '#5a5048'], ['#5a4030', '#c03a2c'], ['#4a4032', '#7a6438'], ['#2f3c52', '#8a3a30'], ['#3a2a20', '#6a7a3c']],
}
export const museumStreetWardrobe = season => WARDROBE[season]

export function paintStreetFolk(season, festive) {
    const [element, context] = canvas(FOLK_PX * 4, FOLK_PX * 3)
    context.lineCap = context.lineJoin = 'round'
    const cold = season === 'winter'
    const cool = cold || season === 'autumn'
    const wear = WARDROBE[season]
    const cell = index => pen(context, (index % 4 + 0.5) * FOLK_PX, (Math.floor(index / 4) + 1) * FOLK_PX, FOLK_PX / FOLK_CELL)
    // A face in profile: brow, nose, lips and chin, an eye and a warm cheek.
    const face = (at, x, y, skin, shade) => {
        at.fill(shade, [[x - 0.05, y - 0.06], [x - 0.055, y - 0.17], [x + 0.045, y - 0.17], [x + 0.04, y - 0.06]])
        at.fill(skin, [[x - 0.1, y], [x - 0.1, y + 0.13, x + 0.02, y + 0.13], [x + 0.095, y + 0.12, x + 0.09, y + 0.03], [x + 0.13, y - 0.012], [x + 0.095, y - 0.024], [x + 0.1, y - 0.05], [x + 0.088, y - 0.06], [x + 0.085, y - 0.1, x + 0.03, y - 0.112], [x - 0.08, y - 0.1, x - 0.1, y]])
        at.oval('rgba(200,70,50,0.35)', x + 0.05, y - 0.03, 0.028)
        at.oval('#1c1410', x + 0.068, y + 0.026, 0.011, 0.015)
        at.line('rgba(60,24,18,0.7)', 0.008, [[x + 0.07, y - 0.066], [x + 0.095, y - 0.062]])
        at.oval(shade, x - 0.03, y - 0.004, 0.02, 0.03)
    }
    // A coat, dress or shirt: shoulder to hem, lit from the front.
    const coat = (at, colour, hem, flare, shoulder = 1.46) => {
        const outline = [[-0.13, shoulder - 0.06], [-0.1, shoulder + 0.03, 0.02, shoulder + 0.02], [0.13, shoulder - 0.02, 0.15, shoulder - 0.22], [0.15 + flare * 0.4, (shoulder + hem) / 2, 0.15 + flare, hem], [-0.17 - flare, hem], [-0.2 - flare * 0.5, (shoulder + hem) / 2, -0.13, shoulder - 0.06]]
        at.fill(colour, outline)
        context.save()
        at.clip(outline)
        const wash = context.createLinearGradient(at.p(-0.3, 0)[0], 0, at.p(0.26, 0)[0], 0)
        wash.addColorStop(0, 'rgba(0,0,0,0.42)')
        wash.addColorStop(0.55, 'rgba(0,0,0,0)')
        wash.addColorStop(1, 'rgba(255,255,255,0.2)')
        context.fillStyle = wash
        context.fillRect(at.p(-0.6, 0)[0], at.p(0, 2)[1], 1.2 * FOLK_PX / FOLK_CELL, 2 * FOLK_PX / FOLK_CELL)
        context.restore()
    }
    const scarf = (at, colour, y = 1.47) => {
        at.fill(colour, [[-0.1, y + 0.05], [0.02, y + 0.01, 0.11, y + 0.03], [0.12, y - 0.05], [0, y - 0.08, -0.12, y - 0.02]])
        at.fill(colour, [[-0.1, y + 0.02], [-0.22, y - 0.02, -0.34, y + 0.05], [-0.33, y - 0.05], [-0.2, y - 0.12, -0.08, y - 0.06]])
    }
    const bobble = (at, x, y, colour, trim) => {
        at.fill(colour, [[x - 0.12, y + 0.03], [x - 0.12, y + 0.19, x + 0.01, y + 0.18], [x + 0.11, y + 0.17, x + 0.1, y + 0.05]])
        at.line(trim, 0.045, [[x - 0.11, y + 0.05], [x + 0.095, y + 0.065]])
        at.oval(trim, x - 0.02, y + 0.2, 0.042)
    }

    { // A woman with long hair and a bag.
        const at = cell(0)
        at.fill('#4a2416', [[-0.12, 1.68], [-0.2, 1.5, -0.2, 1.24], [-0.05, 1.22], [0, 1.6]])
        coat(at, wear[0][1], cool ? 0.62 : 0.72, 0.06)
        if (season === 'summer') coat(at, '#e8c23c', 0.66, 0.1)
        face(at, 0.02, 1.6, '#e6b594', '#c78f70')
        at.fill('#5c2f1c', [[0.075, 1.67], [0.06, 1.75, -0.02, 1.75], [-0.15, 1.75, -0.13, 1.56], [-0.18, 1.4, -0.16, 1.28], [-0.06, 1.3], [-0.05, 1.5, -0.03, 1.62], [0.02, 1.68, 0.075, 1.67]])
        if (cool) scarf(at, '#e8dcc4')
        if (season === 'summer') { at.fill('#ecd9a8', [[-0.16, 1.7], [0.16, 1.72], [0.05, 1.74], [0.03, 1.83, -0.03, 1.83], [-0.1, 1.83, -0.1, 1.72]]); at.line('#c8472c', 0.02, [[-0.1, 1.735], [0.05, 1.745]]) }
        at.box('#3a2018', -0.26, 0.84, 0.19, 0.17)
        at.line('#3a2018', 0.014, [[-0.24, 1], [-0.16, 1.24], [-0.1, 1]])
    }
    { // A man in an overcoat and a trilby.
        const at = cell(1)
        coat(at, wear[1][1], season === 'summer' ? 0.88 : 0.6, 0.03, 1.5)
        at.fill('#f0ebe0', [[0.03, 1.5], [0.12, 1.42], [0.06, 1.34]])
        at.line('#8c2430', 0.02, [[0.075, 1.45], [0.09, 1.36]])
        face(at, 0.02, 1.64, '#dba888', '#b98464')
        at.fill('#2c2420', [[-0.11, 1.68], [-0.12, 1.57], [-0.05, 1.56], [-0.03, 1.68]])
        at.line('#2c2420', 0.022, [[0.075, 1.597], [0.115, 1.59]])
        at.fill('#3b332c', [[-0.17, 1.7], [0.17, 1.695], [0.1, 1.725], [0.1, 1.83, 0, 1.8], [-0.1, 1.85, -0.1, 1.73]])
        at.line('#15110e', 0.03, [[-0.095, 1.735], [0.095, 1.735]])
        if (cold) scarf(at, '#7a2430', 1.5)
    }
    { // A child with a balloon (drawn full size, shown smaller).
        const at = cell(2)
        coat(at, wear[2][1], 0.7, 0.09, 1.42)
        face(at, 0.02, 1.6, '#f0c4a6', '#d29c7c')
        if (cold) { scarf(at, '#c8323c', 1.44); bobble(at, 0.005, 1.6, '#2f7a8c', '#f4ecdc') } else {
            at.fill('#8a5a2c', [[0.08, 1.67], [0.04, 1.76, -0.04, 1.75], [-0.14, 1.73, -0.11, 1.54], [-0.05, 1.55], [-0.02, 1.66]])
            at.fill('#8a5a2c', [[-0.1, 1.66], [-0.26, 1.66, -0.24, 1.44], [-0.15, 1.5, -0.1, 1.58]])
        }
        at.line('#e8e4dc', 0.009, [[0.2, 1.06], [0.24, 1.4, 0.13, 1.92]])
        at.oval('#e0343c', 0.13, 2.13, 0.16, 0.2)
        at.oval('rgba(255,255,255,0.55)', 0.075, 2.21, 0.035, 0.055, 0.5)
        at.line(wear[2][1], 0.09, [[0.03, 1.36], [0.12, 1.16], [0.2, 1.06]])
        at.oval('#f0c4a6', 0.21, 1.06, 0.035)
    }
    { // An old man in a flat cap, his dog's lead in his hand.
        const at = cell(3)
        coat(at, wear[3][1], cool ? 0.72 : 0.86, 0.02, 1.44)
        face(at, 0.045, 1.57, '#e2b091', '#bd8468')
        at.fill('#e8e4dc', [[-0.05, 1.56], [0.03, 1.52, 0.1, 1.54], [0.16, 1.5, 0.12, 1.41], [0.02, 1.38, -0.05, 1.46]])
        at.fill('#e8e4dc', [[-0.09, 1.62], [-0.08, 1.5], [-0.02, 1.52], [-0.02, 1.62]])
        at.fill('#6a6250', [[-0.09, 1.61], [-0.1, 1.74, 0.03, 1.73], [0.12, 1.71, 0.19, 1.635], [0.08, 1.64]])
        at.line(wear[3][1], 0.1, [[0, 1.34], [0.08, 1.1], [0.28, 1.0]])
        at.oval('#e2b091', 0.3, 1.0, 0.04)
        at.line('#8c2430', 0.013, [[0.3, 1], [0.62, 0.62, 0.95, 0.52]])
    }
    { // A visitor: a rucksack and a camera, or home with the tree.
        const at = cell(4)
        if (!festive) at.fill('#4a6a5c', [[-0.12, 1.42], [-0.36, 1.44, -0.36, 1.2], [-0.36, 0.98, -0.14, 0.98]])
        coat(at, wear[4][1], 0.84, 0, 1.46)
        const head = () => {
            face(at, 0.02, 1.6, '#c58d66', '#9c6a48')
            if (cool) bobble(at, 0.005, 1.6, '#e4c24a', '#c8502e')
            else at.fill('#1e1612', [[0.08, 1.65], [0.06, 1.76, -0.04, 1.75], [-0.14, 1.74, -0.11, 1.56], [-0.05, 1.57], [-0.02, 1.66]])
        }
        if (!festive) head()
        else {
            // Over the shoulder, trunk first.
            for (let bough = 0; bough < 46; bough += 1) {
                const t = bough / 45
                const x = 0.58 - t * 1.62
                const wide = 0.05 + 0.23 * Math.min(1, (1 - t) * 1.25) * (t > 0.08 ? 1 : 0.5)
                at.line(['#1f4a2c', '#2f6a3a', '#17381f'][bough % 3], 0.045, [[x, 1.33 + t * 0.02], [x - 0.16, 1.33 + (bough % 2 ? 1 : -1) * wide]])
            }
            at.line('#5a3a22', 0.05, [[0.74, 1.32], [0.5, 1.33]])
            at.line(wear[4][1], 0.1, [[-0.02, 1.34], [0.14, 1.12], [0.3, 1.28]])
            head()
        }
        if (!festive) {
            at.line('#1a1614', 0.014, [[-0.02, 1.46], [0.17, 1.2]])
            at.box('#22201f', 0.12, 1.1, 0.13, 0.1)
            at.oval('#8fa0a8', 0.265, 1.15, 0.02, 0.035)
        }
    }
    { // A woman with her arms full: presents, or a bunch of flowers.
        const at = cell(5)
        coat(at, wear[5][1], cool ? 0.58 : 0.66, 0.08)
        if (season === 'summer') coat(at, '#e2743c', 0.62, 0.12)
        face(at, 0.02, 1.61, '#8a5638', '#6b4028')
        at.oval('#1a1210', -0.045, 1.69, 0.15, 0.135)
        face(at, 0.02, 1.61, '#8a5638', '#6b4028')
        at.fill('#1a1210', [[0.085, 1.68], [0.07, 1.8, -0.06, 1.8], [-0.22, 1.78, -0.18, 1.6], [-0.12, 1.52, -0.07, 1.56], [-0.05, 1.68, 0.085, 1.68]])
        at.line(cool ? '#e2743c' : '#e8c24a', 0.03, [[-0.14, 1.7], [0, 1.735, 0.075, 1.69]])
        if (festive) {
            for (const [y, h, w, paper, ribbon] of [[1.0, 0.17, 0.36, '#c8323c', '#f2e2b8'], [1.17, 0.13, 0.28, '#2f6a8c', '#f4f0e4'], [1.3, 0.11, 0.2, '#e8d9b4', '#b8262e']]) {
                at.box(paper, 0.32 - w / 2, y, w, h)
                at.box(ribbon, 0.3, y, 0.035, h)
            }
        } else {
            at.fill('#f0e6d2', [[0.14, 1.02], [0.24, 1.0], [0.42, 1.3], [0.2, 1.36]])
            for (let bloom = 0; bloom < 9; bloom += 1) at.oval(['#e0566c', '#f4c24a', '#f6efe2'][bloom % 3], 0.2 + (bloom % 3) * 0.1, 1.34 + Math.floor(bloom / 3) * 0.06 + (bloom % 2) * 0.03, 0.045)
        }
        at.line(wear[5][1], 0.1, [[0, 1.36], [0.08, 1.08], [0.3, 1.02]])
        at.oval('#8a5638', 0.34, 1.02, 0.036)
    }
    { // The dog: a terrier with somewhere to be.
        const at = cell(6)
        at.line('#c89a62', 0.06, [[-0.27, 0.46], [-0.36, 0.52, -0.38, 0.64]])
        at.fill('#c89a62', [[-0.3, 0.48], [-0.1, 0.56, 0.16, 0.52], [0.24, 0.5, 0.25, 0.36], [0.1, 0.26, -0.28, 0.3]])
        at.fill(cold ? '#b8262e' : '#8a5a34', [[-0.16, 0.54], [0.12, 0.54], [0.13, 0.3], [-0.17, 0.3]])
        at.fill('#d8ae74', [[0.14, 0.48], [0.2, 0.7, 0.3, 0.7], [0.4, 0.69, 0.41, 0.6], [0.5, 0.585], [0.49, 0.53], [0.38, 0.51, 0.27, 0.4]])
        at.fill('#8a5a34', [[0.2, 0.7], [0.12, 0.62, 0.17, 0.53], [0.27, 0.6, 0.28, 0.7]])
        at.oval('#1a120c', 0.5, 0.57, 0.026)
        at.oval('#1a120c', 0.37, 0.625, 0.015)
        at.line('#8c2430', 0.03, [[0.17, 0.5], [0.29, 0.44]])
    }
    { // An umbrella, for when it rains (the glass gives it a colour).
        const at = cell(7)
        at.line('#2a2624', 0.02, [[0.1, 1.05], [0.06, 2.06]])
        at.fill('#ffffff', [[-0.56, 1.8], [-0.44, 2.14, 0.06, 2.18], [0.56, 2.14, 0.68, 1.8], [0.5, 1.87, 0.38, 1.8], [0.22, 1.88, 0.06, 1.8], [-0.1, 1.88, -0.26, 1.8], [-0.42, 1.87, -0.56, 1.8]])
        for (const [x, bend] of [[-0.26, -0.22], [0.38, 0.32]]) at.line('rgba(0,0,0,0.28)', 0.012, [[0.06, 2.17], [bend, 2.08, x, 1.81]])
        at.fill('rgba(0,0,0,0.2)', [[-0.56, 1.8], [-0.44, 2.14, 0.06, 2.18], [-0.24, 2.08, -0.26, 1.8], [-0.42, 1.87, -0.56, 1.8]])
    }
    if (cold) { // The snowman by the doors (the glass lets him sag when it rains).
        const at = cell(8)
        for (const [y, r] of [[0.34, 0.4], [0.88, 0.29], [1.3, 0.21]]) {
            at.oval('#c3d0e2', 0, y, r)
            at.oval('#eef3fb', r * 0.1, y + r * 0.1, r * 0.88)
            at.oval('#ffffff', r * 0.26, y + r * 0.3, r * 0.5)
        }
        for (const side of [-1, 1]) {
            const hand = [side * 0.72, 1.18 + side * 0.08]
            at.line('#4a3426', 0.035, [[side * 0.24, 0.94], hand])
            for (const way of [-0.09, 0.02, 0.12]) at.line('#4a3426', 0.022, [hand, [hand[0] + side * 0.1, hand[1] + way]])
        }
        at.line('#c4242c', 0.1, [[-0.2, 1.1], [0, 1.02, 0.2, 1.1]])
        at.line('#c4242c', 0.09, [[0.13, 1.07], [0.2, 0.74]])
        for (const y of [1.0, 0.9, 0.77]) at.oval('#1c1a1a', 0.02, y, 0.024)
        for (const side of [-1, 1]) at.oval('#17171a', side * 0.075, 1.36, 0.024)
        at.line('#ee7a22', 0.05, [[0, 1.3], [0.17, 1.28]])
        for (let dot = -2; dot < 3; dot += 1) at.oval('#17171a', dot * 0.045, 1.205 + dot * dot * 0.009, 0.013)
        at.line('#1c1c22', 0.05, [[-0.27, 1.47], [0.27, 1.47]])
        at.fill('#1c1c22', [[-0.17, 1.47], [-0.15, 1.8], [0.15, 1.8], [0.17, 1.47]])
        at.line('#c4242c', 0.05, [[-0.15, 1.53], [0.15, 1.53]])
    }
    { // Somebody on a delivery bicycle (wheels and legs are the glass's).
        const at = cell(9)
        const frame = festive ? '#b8262e' : '#2f6a5a'
        at.line(frame, 0.035, [[-0.53, 0.34], [-0.2, 0.84], [0.4, 0.78], [-0.02, 0.3], [-0.53, 0.34]])
        at.line(frame, 0.035, [[-0.02, 0.3], [-0.2, 0.88]])
        at.line(frame, 0.035, [[0.38, 0.86], [0.53, 0.34]])
        at.line('#1a1614', 0.07, [[-0.32, 0.93], [-0.1, 0.92]])
        at.line('#2a2624', 0.03, [[0.38, 0.84], [0.36, 1.04], [0.46, 1.06]])
        // The basket on the front, full.
        const load = festive ? ['#c8323c', '#e8d9b4', '#2f6a8c'] : season === 'autumn' ? ['#e07a24', '#c85a1c', '#e8a83c'] : season === 'spring' ? ['#e8648a', '#f4c83c', '#f6efe2'] : ['#c89a5a', '#d8b078', '#b8803c']
        if (festive) { at.box(load[0], 0.5, 1.1, 0.24, 0.22); at.box('#f2e2b8', 0.6, 1.1, 0.035, 0.22); at.box(load[1], 0.7, 1.1, 0.2, 0.15); at.box(load[2], 0.55, 1.32, 0.18, 0.12) } else for (let item = 0; item < 9; item += 1) at.oval(load[item % 3], 0.5 + (item % 5) * 0.1, 1.13 + Math.floor(item / 5) * 0.09 + (item % 2) * 0.03, 0.07)
        at.fill('#a8743c', [[0.46, 1.12], [0.94, 1.12], [0.88, 0.84], [0.52, 0.84]])
        for (const y of [0.92, 1.0, 1.08]) at.line('#7a4c24', 0.014, [[0.5, y], [0.92, y]])
        // Leaning into it.
        at.fill(cold ? '#d8a62c' : '#e8dcc0', [[-0.32, 0.92], [-0.3, 1.3, -0.02, 1.5], [0.14, 1.52, 0.16, 1.38], [0.1, 1.1, -0.06, 0.9]])
        at.fill('rgba(0,0,0,0.2)', [[-0.32, 0.92], [-0.3, 1.3, -0.02, 1.5], [-0.06, 1.3, -0.16, 0.92]])
        face(at, 0.14, 1.64, '#d8a184', '#b07a5c')
        if (cool) { bobble(at, 0.125, 1.64, '#c8323c', '#f4ecdc'); at.fill('#f4ecdc', [[0, 1.56], [0.1, 1.5, 0.2, 1.54], [0.2, 1.46], [0.06, 1.42, -0.04, 1.48]]); at.fill('#f4ecdc', [[0, 1.55], [-0.2, 1.62, -0.42, 1.52], [-0.4, 1.44], [-0.2, 1.5, 0, 1.46]]) } else at.fill('#d8c49a', [[0, 1.69], [0.02, 1.8, 0.14, 1.8], [0.26, 1.78, 0.3, 1.7]])
        at.line(cold ? '#c08e1c' : '#cfc09c', 0.1, [[0.02, 1.38], [0.16, 1.14, 0.4, 1.07]])
        at.oval('#d8a184', 0.42, 1.07, 0.04)
    }
    { // Three carol singers, heads together over their books.
        const at = cell(10)
        for (const [x, tall, dress, hat, skin, shade] of [[-0.55, 1, '#7a1f2c', '#e8dcc4', '#e6b594', '#c78f70'], [0.02, 1.06, '#20344e', '#c8323c', '#8a5638', '#6b4028'], [0.56, 0.86, '#2c5a42', '#d8a62c', '#f0c4a6', '#d29c7c']]) {
            at.line('#1a1412', 0.09, [[x - 0.07, 0.04], [x + 0.08, 0.04]])
            at.fill(dress, [[x - 0.13, 1.4 * tall], [x, 1.52 * tall, x + 0.13, 1.4 * tall], [x + 0.26, 0.08], [x - 0.26, 0.08]])
            at.fill('rgba(0,0,0,0.25)', [[x - 0.13, 1.4 * tall], [x - 0.06, 1.44 * tall], [x - 0.1, 0.08], [x - 0.26, 0.08]])
            at.oval(shade, x, 1.5 * tall, 0.055, 0.07)
            at.oval(skin, x, 1.6 * tall, 0.105, 0.125)
            for (const side of [-1, 1]) { at.oval('#1c1410', x + side * 0.04, 1.625 * tall, 0.012, 0.016); at.oval('rgba(220,80,60,0.45)', x + side * 0.062, 1.575 * tall, 0.024) }
            at.oval('#5a1a18', x, 1.555 * tall, 0.02, 0.028)
            at.fill(hat, [[x - 0.12, 1.64 * tall], [x - 0.1, 1.8 * tall, x, 1.8 * tall], [x + 0.1, 1.8 * tall, x + 0.12, 1.64 * tall], [x, 1.69 * tall, x - 0.12, 1.64 * tall]])
            at.oval('#fbf6ea', x, 1.8 * tall, 0.04)
            at.line(hat, 0.07, [[x - 0.1, 1.46 * tall], [x, 1.42 * tall, x + 0.1, 1.46 * tall]])
            for (const side of [-1, 1]) { at.line(dress, 0.085, [[x + side * 0.13, 1.34 * tall], [x + side * 0.19, 1.14 * tall], [x + side * 0.08, 1.1 * tall]]); at.fill('#f6efdc', [[x, 1.08 * tall], [x + side * 0.13, 1.13 * tall], [x + side * 0.13, 1.25 * tall], [x, 1.2 * tall]]) }
        }
        // Their lantern on its pole.
        at.line('#3a2a1c', 0.03, [[-0.94, 0.04], [-0.94, 2.0], [-0.8, 2.06]])
        at.fill('#2a2018', [[-0.89, 1.97], [-0.71, 1.97], [-0.8, 2.05]])
        at.box('#ffd88a', -0.87, 1.76, 0.14, 0.2)
        at.line('#2a2018', 0.018, [[-0.87, 1.76], [-0.87, 1.96], [-0.73, 1.96], [-0.73, 1.76], [-0.87, 1.76]])
    }
    { // A snowball, burst on the glass.
        const at = cell(11)
        for (let lump = 0; lump < 46; lump += 1) {
            const [turn, away] = [lump * 2.39996, 0.62 * Math.sqrt(lump / 46)]
            at.oval(lump % 3 ? '#f4f8fd' : '#dbe6f2', Math.cos(turn) * away * (lump % 5 ? 0.72 : 1.15), 1.2 + Math.sin(turn) * away * (lump % 4 ? 0.74 : 1.1), 0.26 * (1 - lump / 60) * (lump % 5 ? 1 : 0.45))
        }
    }
    return element
}

// ------------------------------------------------------------ the traffic

const WHEELS = [-1.36, 1.36]
export function paintStreetCars(season, festive) {
    const [element, context] = canvas(CAR_PX[0] * 2, CAR_PX[1] * 4)
    context.lineCap = context.lineJoin = 'round'
    const snow = season === 'winter'
    const cell = index => pen(context, (index % 2 + 0.5) * CAR_PX[0], (Math.floor(index / 2) + 1) * CAR_PX[1], CAR_PX[0] / CAR_CELL[0])
    // Body, glass and brightwork. `body` runs round the shell from the tail;
    // `panes` are its windows; `roof` is where snow lies.
    const car = (index, { body, panes, colour, two = null, roof, doors = [], waist = 0.86, folk = [0.35], extra = null, first = null }) => {
        const at = cell(index)
        first?.(at)
        if (snow) at.line('#f2f6fc', 0.12, roof.map(point => point.map((value, axis) => (axis % 2 ? value + 0.03 : value))))
        at.fill('#0c0d10', [[-2.02, 0.42], [-2.0, 0.26], [2.0, 0.26], [2.04, 0.42]])
        at.fill(colour, body)
        context.save()
        at.clip(body)
        if (two) at.box(two, -2.4, 0, 4.8, waist - 0.08)
        // The sky along its shoulder, the road's shadow under its sills.
        context.fillStyle = at.down(2.3, 0.2, [[0, 'rgba(255,255,255,0.32)'], [0.45, 'rgba(255,255,255,0.05)'], [0.62, 'rgba(255,255,255,0.3)'], [0.7, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.6)']])
        context.fillRect(...at.p(-2.7, 2.4), 5.4 * CAR_PX[0] / CAR_CELL[0], CAR_PX[1])
        context.restore()
        for (const pane of panes) {
            at.fill('#1a2026', pane)
            context.save()
            at.clip(pane)
            // Whoever is inside.
            for (const x of folk) {
                at.oval('#4a3a34', x, 1.2, 0.1, 0.125)
                at.fill('#33302e', [[x - 0.2, 0.8], [x - 0.18, 1.08, x, 1.08], [x + 0.18, 1.08, x + 0.2, 0.8]])
            }
            at.fill('rgba(190,214,232,0.42)', [[-2.4, 2.2], [-0.4, 2.2], [-1.4, 0.7], [-2.4, 0.7]])
            at.fill('rgba(190,214,232,0.3)', [[0.1, 2.2], [0.5, 2.2], [-0.4, 0.7], [-0.8, 0.7]])
            at.fill('rgba(190,214,232,0.36)', [[1.0, 2.2], [2.4, 2.2], [1.9, 0.7], [0.3, 0.7]])
            context.restore()
            at.line('rgba(214,220,226,0.8)', 0.022, [...pane, pane[0]])
        }
        for (const x of doors) {
            at.line('rgba(0,0,0,0.5)', 0.012, [[x, waist], [x, 0.4]])
            at.line('#dfe3e6', 0.026, [[x - 0.2, waist - 0.12], [x - 0.08, waist - 0.12]])
        }
        for (const x of WHEELS) {
            at.oval('#090a0c', x, 0.36, 0.415)
            at.oval('#17181b', x, 0.34, 0.34)
            at.oval('#c9ced3', x, 0.34, 0.2)
            at.oval('#6d7379', x, 0.34, 0.145)
            at.oval('#e4e8ec', x, 0.34, 0.07)
        }
        // Bumpers and lamps, where the glass puts their light.
        at.line('#cfd4d9', 0.075, [[-2.16, 0.47], [-1.86, 0.45]])
        at.line('#cfd4d9', 0.075, [[1.86, 0.45], [2.17, 0.47]])
        at.oval('#d9dde1', 2.05, 0.72, 0.1, 0.125)
        at.oval('#fff6dc', 2.07, 0.72, 0.065, 0.095)
        at.oval('#a01c18', -2.1, 0.74, 0.05, 0.1)
        if (snow) at.line('#f2f6fc', 0.05, roof.map(point => point.map((value, axis) => (axis % 2 ? value + 0.035 : value))))
        extra?.(at)
    }
    const saloon = [[-2.12, 0.42], [-2.18, 0.8, -2.04, 0.93], [-1.7, 0.98, -1.5, 0.98], [-1.28, 1.44, -0.9, 1.46], [-0.1, 1.52, 0.34, 1.44], [0.64, 1.38, 0.98, 0.98], [1.7, 0.96, 1.98, 0.88], [2.16, 0.78, 2.1, 0.42]]
    const saloonGlass = [[[-1.3, 0.98], [-1.14, 1.34, -0.84, 1.37], [-0.36, 1.38], [-0.36, 0.98]], [[-0.26, 0.98], [-0.26, 1.385], [0.3, 1.36], [0.5, 1.3, 0.8, 0.98]]]
    const saloonRoof = [[-1.0, 1.44], [-0.3, 1.5, 0.36, 1.42]]

    // A black cab.
    car(0, { colour: '#17191d', waist: 0.96, doors: [-0.42, 0.5], folk: [0.56, -0.72], roof: [[-1.25, 1.66], [-0.3, 1.74, 0.5, 1.64]],
        body: [[-2.1, 0.42], [-2.14, 1.02, -1.86, 1.04], [-1.72, 1.6, -1.2, 1.66], [-0.3, 1.74, 0.48, 1.66], [0.72, 1.6, 0.98, 1.06], [1.8, 1.04, 2.02, 0.92], [2.14, 0.8, 2.1, 0.42]],
        panes: [[[-1.58, 1.06], [-1.46, 1.5, -1.14, 1.54], [-0.5, 1.57], [-0.5, 1.06]], [[-0.38, 1.06], [-0.38, 1.57], [0.42, 1.54], [0.6, 1.44, 0.8, 1.06]]],
        extra: at => { at.box('#f2a428', 0.04, 1.68, 0.44, 0.16); at.write('TAXI', 0.26, 1.765, 0.13, '#241606', 'Arial, sans-serif') } })
    // A family saloon in two reds.
    car(1, { colour: '#a3242a', two: '#6e161c', body: saloon, panes: saloonGlass, roof: saloonRoof, doors: [-0.31, 0.72], folk: [0.28, -0.8],
        extra: at => at.line('#dfe3e6', 0.03, [[-2.06, 0.8], [2.0, 0.78]]) })
    // An estate with timbered sides, and something large on the roof.
    car(2, { colour: '#2f5a48', roof: [[-1.8, 1.5], [-0.6, 1.56, 0.42, 1.46]], doors: [-0.5, 0.5], folk: [0.4, -0.3],
        body: [[-2.12, 0.42], [-2.16, 1.2, -1.96, 1.46], [-1.0, 1.58, 0.4, 1.48], [0.7, 1.42, 1.04, 1.0], [1.74, 0.98, 2.0, 0.88], [2.16, 0.78, 2.1, 0.42]],
        panes: [[[-1.96, 1.0], [-1.92, 1.38], [-1.2, 1.42], [-1.2, 1.0]], [[-1.1, 1.0], [-1.1, 1.425], [-0.4, 1.42], [-0.4, 1.0]], [[-0.3, 1.0], [-0.3, 1.42], [0.36, 1.38], [0.56, 1.32, 0.86, 1.0]]],
        extra: at => {
            at.box('#a8763c', -1.98, 0.77, 1.5, 0.15)
            for (const x of [-1.98, -1.24, -0.52]) at.box('#d8a862', x, 0.75, 0.05, 0.19)
            at.line('#d8a862', 0.045, [[-1.98, 0.94], [-0.48, 0.94]])
            for (const x of [-1.4, 0]) at.line('#3a3c40', 0.03, [[x, 1.5], [x, 1.62]])
            if (snow) {
                for (let bough = 0; bough < 110; bough += 1) {
                    const t = bough / 109
                    const wide = 0.03 + 0.26 * (1 - t) ** 0.8
                    at.line(['#1d4a2a', '#2c6a3a', '#3b7c46'][bough % 3], 0.04, [[1.02 - t * 2.7, 1.74 + t * 0.03], [0.88 - t * 2.7, 1.77 + ((bough * 7) % 11 / 5 - 1) * wide]])
                }
                at.line('#5a3a22', 0.07, [[1.2, 1.74], [0.9, 1.74]])
                for (const x of [-1.1, 0.2]) at.line('#c8323c', 0.025, [[x, 1.56], [x - 0.05, 1.98]])
            } else {
                at.box('#8a4a28', -1.3, 1.6, 0.8, 0.3)
                at.box('#c89a58', -0.45, 1.6, 0.6, 0.22)
                at.line('#e8d0a0', 0.02, [[-0.9, 1.6], [-0.9, 1.9]])
            }
        } })
    // A florist's van.
    car(3, { colour: '#efe4ca', two: '#3f7a72', waist: 0.94, doors: [0.42], folk: [0.92], roof: [[-1.98, 2.06], [-0.6, 2.12, 0.6, 2.02]],
        body: [[-2.1, 0.42], [-2.16, 1.8, -2.06, 2.0], [-0.6, 2.14, 0.6, 2.04], [1.06, 1.98, 1.36, 1.14], [1.94, 1.08, 2.04, 0.92], [2.16, 0.7, 2.1, 0.42]],
        panes: [[[0.52, 1.14], [0.52, 1.84], [0.86, 1.84, 1.14, 1.14]]],
        extra: at => {
            at.write('FLOWERS', -0.86, 1.5, 0.34, '#2c5a52')
            for (const [x, colour] of [[-1.86, '#d8485c'], [0.14, '#e8a63c']]) for (let petal = 0; petal < 6; petal += 1) at.oval(petal ? colour : '#f6e2a0', x + (petal ? Math.cos(petal * 1.257) * 0.06 : 0), 1.52 + (petal ? Math.sin(petal * 1.257) * 0.06 : 0), 0.045)
            if (festive) for (let sprig = 0; sprig < 34; sprig += 1) { const a = sprig / 34 * Math.PI * 2; at.line(['#1d4a2a', '#2f6e3c'][sprig % 2], 0.045, [[2.1 + Math.cos(a) * 0.05, 0.98 + Math.sin(a) * 0.12], [2.1 + Math.cos(a) * 0.09, 0.98 + Math.sin(a) * 0.17]]) }
        } })
    // A little round one.
    car(4, { colour: '#7fb3c8', waist: 0.9, doors: [-0.42], folk: [0.1], roof: [[-0.98, 1.4], [-0.3, 1.6, 0.4, 1.36]],
        body: [[-2.08, 0.42], [-2.1, 0.74, -1.86, 0.92], [-1.3, 1.6, -0.24, 1.55], [0.42, 1.52, 0.84, 1.02], [1.3, 1.04, 1.74, 0.94], [2.14, 0.78, 2.08, 0.42]],
        panes: [[[-1.42, 1.0], [-1.06, 1.4, -0.5, 1.43], [-0.5, 1.0]], [[-0.4, 1.0], [-0.4, 1.44], [0.24, 1.42, 0.66, 1.0]]],
        extra: at => { for (const x of WHEELS) at.line('#6a9cb2', 0.07, [[x - 0.47, 0.44], [x - 0.36, 0.86, x, 0.86], [x + 0.36, 0.86, x + 0.47, 0.44]]) } })
    // A pick-up with a load.
    car(5, { colour: '#d0952c', waist: 0.92, doors: [-0.12, 0.78], folk: [0.36], roof: [[-0.14, 1.6], [0.2, 1.66, 0.5, 1.58]],
        body: [[-2.14, 0.42], [-2.14, 0.96], [-0.3, 0.96], [-0.28, 1.5, -0.1, 1.6], [0.2, 1.68, 0.52, 1.58], [0.72, 1.5, 0.96, 1.02], [1.74, 1, 2, 0.9], [2.16, 0.78, 2.1, 0.42]],
        panes: [[[-0.1, 1.02], [-0.1, 1.5], [0.42, 1.48], [0.6, 1.4, 0.8, 1.02]]],
        first: at => {
            const load = festive ? ['#c8323c', '#2f6a8c', '#e8d9b4', '#2f6a42'] : season === 'autumn' ? ['#e07a24', '#c8601c'] : ['#a8763c', '#8a5a2c']
            for (let item = 0; item < 7; item += 1) {
                const x = -2.0 + item * 0.24
                if (season === 'autumn') at.oval(load[item % 2], x + 0.1, 1.06 + (item % 2) * 0.1, 0.17, 0.14)
                else { at.box(load[item % load.length], x, 0.9, 0.25, 0.3 + ((item * 5) % 4) * 0.08); at.box('rgba(255,240,210,0.7)', x + 0.1, 0.9, 0.04, 0.3 + ((item * 5) % 4) * 0.08) }
            }
        } })
    // The post.
    car(6, { colour: '#c4202a', waist: 0.96, doors: [0.42], folk: [0.92], roof: [[-1.96, 1.92], [-0.6, 1.98, 0.5, 1.9]],
        body: [[-2.1, 0.42], [-2.14, 1.7, -2.02, 1.9], [-0.6, 2.0, 0.5, 1.92], [0.98, 1.86, 1.26, 1.1], [1.92, 1.06, 2.04, 0.92], [2.16, 0.7, 2.1, 0.42]],
        panes: [[[0.52, 1.1], [0.52, 1.74], [0.82, 1.74, 1.06, 1.1]]],
        extra: at => { at.write('POST', -0.84, 1.42, 0.36, '#f4c94a'); at.line('#f4c94a', 0.025, [[-1.9, 1.16], [0.3, 1.16]]) } })
    // A silver coupé.
    car(7, { colour: '#aeb8c0', waist: 0.84, doors: [-0.5], folk: [-0.02], roof: [[-0.86, 1.27], [-0.3, 1.34, 0.12, 1.26]],
        body: [[-2.14, 0.42], [-2.14, 0.76, -1.9, 0.88], [-1.5, 0.94, -1.36, 0.96], [-1.0, 1.26, -0.72, 1.29], [-0.2, 1.34, 0.12, 1.28], [0.5, 1.2, 0.9, 0.92], [1.6, 0.9, 1.92, 0.82], [2.18, 0.72, 2.1, 0.42]],
        panes: [[[-1.12, 0.94], [-0.88, 1.18, -0.68, 1.2], [-0.56, 1.2], [-0.56, 0.94]], [[-0.46, 0.94], [-0.46, 1.215], [0.1, 1.19], [0.38, 1.12, 0.68, 0.94]]],
        extra: at => at.line('#dfe3e6', 0.022, [[-2.0, 0.66], [2.0, 0.64]]) })
    return element
}

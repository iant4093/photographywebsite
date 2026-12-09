// Museum wall labels: title, a small-caps line with the year and photograph
// count, and a one-line caption from the album description when it has one.
export function museumPlaqueLines(album = {}) {
    const title = String(album.title || 'Untitled').trim() || 'Untitled'
    const date = album.publishAt || album.createdAt
    const year = date && !Number.isNaN(Date.parse(date)) ? String(new Date(date).getUTCFullYear()) : ''
    const count = Number(album.imageCount)
    const photographs = Number.isFinite(count) && count > 0 ? `${count} ${count === 1 ? 'photograph' : 'photographs'}` : ''
    const meta = [year, photographs].filter(Boolean).join(' · ')
    const caption = String(album.description || '').replace(/\s+/g, ' ').trim()
    return { title, meta, caption }
}

function fitText(context, text, maxWidth) {
    if (!text || context.measureText(text).width <= maxWidth) return text
    let low = 0
    let high = text.length
    while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        if (context.measureText(`${text.slice(0, middle).trimEnd()}…`).width <= maxWidth) low = middle
        else high = middle - 1
    }
    return `${text.slice(0, low).trimEnd()}…`
}

// Lettering is cut into the plate: a dark lip above each stroke (and, for the
// title, a faint highlight below it) reads as engraving under the top light.
function engrave(context, text, x, y, maxWidth, color, highlight = false) {
    context.fillStyle = 'rgba(0, 0, 0, 0.55)'
    context.fillText(text, x, y - 1, maxWidth)
    if (highlight) {
        context.fillStyle = 'rgba(255, 236, 200, 0.14)'
        context.fillText(text, x, y + 1, maxWidth)
    }
    context.fillStyle = color
    context.fillText(text, x, y, maxWidth)
}

function spaced(context, value) {
    if ('letterSpacing' in context) context.letterSpacing = value
}

const GOLD = '#c59d62'
const plateTemplates = new Map()

// The plate, bevel, rules and centre ornament are identical on every label.
// Paint them once per tile size and stamp the bitmap, so a room's atlas only
// pays for its lettering.
function plateTemplate(width, height, hasCaption) {
    const key = `${width}x${height}:${hasCaption ? 1 : 0}`
    let canvas = plateTemplates.get(key)
    if (canvas) return canvas
    canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const plate = context.createLinearGradient(0, 0, 0, height)
    plate.addColorStop(0, '#2a211b')
    plate.addColorStop(0.55, '#1f1814')
    plate.addColorStop(1, '#171210')
    context.fillStyle = plate
    context.fillRect(0, 0, width, height)
    // A bevelled edge drawn into the face: light top/left, dark bottom/right.
    const bevel = Math.max(2, Math.round(height * 0.035))
    context.fillStyle = 'rgba(255, 228, 182, 0.16)'
    context.fillRect(0, 0, width, bevel)
    context.fillRect(0, 0, bevel, height)
    context.fillStyle = 'rgba(0, 0, 0, 0.45)'
    context.fillRect(0, height - bevel, width, bevel)
    context.fillRect(width - bevel, 0, bevel, height)
    const inset = bevel + Math.round(height * 0.05)
    context.strokeStyle = GOLD
    context.lineWidth = Math.max(1.5, height * 0.018)
    context.strokeRect(inset, inset, width - inset * 2, height - inset * 2)
    const inner = plateInner(width, height)
    context.lineWidth = 1
    context.strokeStyle = 'rgba(197, 157, 98, 0.6)'
    context.strokeRect(inner, inner, width - inner * 2, height - inner * 2)
    context.fillStyle = GOLD
    for (const [cx, cy] of [[inset, inset], [width - inset, inset], [inset, height - inset], [width - inset, height - inset]]) {
        context.beginPath()
        context.arc(cx, cy, Math.max(1.5, height * 0.022), 0, Math.PI * 2)
        context.fill()
    }
    const center = width / 2
    const ruleY = height * plaqueRows(width, height, hasCaption).rule
    const ruleHalf = width * 0.08
    context.strokeStyle = 'rgba(197, 157, 98, 0.85)'
    context.beginPath()
    context.moveTo(center - ruleHalf, ruleY)
    context.lineTo(center - 5, ruleY)
    context.moveTo(center + 5, ruleY)
    context.lineTo(center + ruleHalf, ruleY)
    context.stroke()
    context.beginPath()
    context.moveTo(center, ruleY - 3)
    context.lineTo(center + 3, ruleY)
    context.lineTo(center, ruleY + 3)
    context.lineTo(center - 3, ruleY)
    context.closePath()
    context.fill()
    plateTemplates.set(key, canvas)
    return canvas
}

// Where each line sits (fractions of the plate's height). Lettering is sized
// from `unit`, the height of a plate in the original 4.5 : 1 proportion, so a
// taller plate keeps the same lettering and spends the extra height on space
// between the lines and below the caption.
function plaqueUnit(width, height) {
    return Math.min(height, width / 4.53)
}

function plaqueRows(width, height, hasCaption) {
    const roomy = height / plaqueUnit(width, height) > 1.1
    if (!hasCaption) return { title: 0.38, rule: 0.6, meta: 0.75, caption: 0 }
    return roomy
        ? { title: 0.29, rule: 0.465, meta: 0.585, caption: 0.735 }
        : { title: 0.32, rule: 0.52, meta: 0.645, caption: 0.81 }
}

function plateInner(width, height) {
    const bevel = Math.max(2, Math.round(height * 0.035))
    return bevel + Math.round(height * 0.05) + Math.max(3, Math.round(height * 0.045))
}

export function drawMuseumPlaque(context, lines, x, y, width, height) {
    const hasCaption = Boolean(lines.caption)
    context.drawImage(plateTemplate(width, height, hasCaption), x, y)
    context.save()
    context.translate(x, y)
    const textWidth = width - plateInner(width, height) * 2 - plaqueUnit(width, height) * 0.2
    const center = width / 2
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const rows = plaqueRows(width, height, hasCaption)
    const unit = plaqueUnit(width, height)
    const titleY = height * rows.title
    const metaY = height * rows.meta
    const captionY = height * rows.caption

    spaced(context, '0.5px')
    context.font = `500 ${Math.round(unit * 0.27)}px Georgia, 'Times New Roman', serif`
    engrave(context, fitText(context, lines.title, textWidth), center, titleY, textWidth, '#f1e6d2', true)
    if (lines.meta) {
        spaced(context, `${Math.max(1, Math.round(unit * 0.025))}px`)
        context.font = `600 ${Math.round(unit * 0.115)}px Georgia, 'Times New Roman', serif`
        engrave(context, fitText(context, lines.meta.toUpperCase(), textWidth), center, metaY, textWidth, '#cdb185')
    }
    if (hasCaption) {
        spaced(context, '0px')
        context.font = `italic 400 ${Math.round(unit * 0.12)}px Georgia, 'Times New Roman', serif`
        engrave(context, fitText(context, lines.caption, textWidth), center, captionY, textWidth, '#b9ab94')
    }
    spaced(context, '0px')
    context.restore()
}

// Signs and placards (door signs, end-wall titles, the reception name
// panel): a dark lacquered field with a double gilt rule, corner rosettes,
// an engraved serif title, a small ornament rule and a letter-spaced line.
export function drawMuseumSign(context, title, subtitle, width, height, dark = true) {
    const field = context.createLinearGradient(0, 0, 0, height)
    field.addColorStop(0, dark ? '#241d18' : '#f2ece0')
    field.addColorStop(1, dark ? '#181310' : '#e5dccb')
    context.fillStyle = field
    context.fillRect(0, 0, width, height)
    const gold = dark ? '#c19a5e' : '#6a5038'
    const border = Math.max(4, Math.round(height * 0.03))
    context.strokeStyle = gold
    context.lineWidth = border
    context.strokeRect(border * 1.5, border * 1.5, width - border * 3, height - border * 3)
    const inner = border * 3.4
    context.lineWidth = Math.max(1, border * 0.35)
    context.strokeRect(inner, inner, width - inner * 2, height - inner * 2)
    context.fillStyle = gold
    for (const [x, y] of [[inner, inner], [width - inner, inner], [inner, height - inner], [width - inner, height - inner]]) {
        context.beginPath()
        context.arc(x, y, border * 0.9, 0, Math.PI * 2)
        context.fill()
    }
    const center = width / 2
    const padding = Math.max(36, Math.round(width * 0.075))
    const maxWidth = width - padding * 2
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const longest = Math.max(8, title.length)
    const fontSize = Math.max(Math.round(height * 0.18), Math.min(Math.round(height * 0.34), Math.floor((width * 1.2) / longest)))
    context.font = `500 ${fontSize}px Georgia, 'Times New Roman', serif`
    spaced(context, `${Math.max(0, Math.round(fontSize * 0.02))}px`)
    const titleY = subtitle ? height * 0.42 : height / 2
    engrave(context, fitText(context, title, maxWidth), center, titleY, maxWidth, dark ? '#f3ead9' : '#211d18', true)
    if (subtitle) {
        const ruleY = height * 0.62
        const ruleHalf = Math.min(width * 0.12, fontSize * 2.2)
        context.strokeStyle = gold
        context.lineWidth = Math.max(1, height * 0.008)
        context.beginPath()
        context.moveTo(center - ruleHalf, ruleY)
        context.lineTo(center - height * 0.03, ruleY)
        context.moveTo(center + height * 0.03, ruleY)
        context.lineTo(center + ruleHalf, ruleY)
        context.stroke()
        const diamond = height * 0.018
        context.beginPath()
        context.moveTo(center, ruleY - diamond)
        context.lineTo(center + diamond, ruleY)
        context.lineTo(center, ruleY + diamond)
        context.lineTo(center - diamond, ruleY)
        context.closePath()
        context.fill()
        const subtitleSize = Math.max(16, Math.round(height * 0.1))
        context.font = `600 ${subtitleSize}px Georgia, 'Times New Roman', serif`
        spaced(context, `${Math.round(subtitleSize * 0.2)}px`)
        engrave(context, fitText(context, subtitle.toUpperCase(), maxWidth), center, height * 0.78, maxWidth, dark ? '#cbb48d' : '#6f6256')
    }
    spaced(context, '0px')
}

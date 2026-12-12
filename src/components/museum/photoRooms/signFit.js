// Sizes a plate for a line of text, in metres: the plate grows with the text
// from `minWidth` up to `maxWidth`; beyond that the text breaks onto two
// lines (the plate grows taller) and then shrinks until it fits, so it never
// runs off the plate. `measure(text)` gives the text's width at a font size
// of 1 (canvas widths scale with the font size).
export function fitPlate(text, measure, { minWidth = 1.4, maxWidth = 2.3, font = 0.108, minFont = 0.088, padX = 0.1, padY = 0.075, lineHeight = 0.26 } = {}) {
    const room = maxWidth - 2 * padX
    const one = measure(text)
    const plate = (lines, size, widest) => {
        const height = lines.length === 1 ? lineHeight : Math.max(lineHeight, lines.length * size * 1.22 + 2 * padY)
        return { lines, font: size, width: Math.min(maxWidth, Math.max(minWidth, widest * size + 2 * padX)), height }
    }
    if (one * font <= room) return plate([text], font, one)
    const single = room / one
    if (single >= minFont) return plate([text], single, one)
    // Two lines, broken at the space that keeps the longer line shortest.
    let best = null
    for (let index = text.indexOf(' '); index > 0; index = text.indexOf(' ', index + 1)) {
        const lines = [text.slice(0, index), text.slice(index + 1)]
        const widest = Math.max(...lines.map(measure))
        if (!best || widest < best.widest) best = { lines, widest }
    }
    if (!best || room / best.widest <= single) return plate([text], single, one)
    return plate(best.lines, Math.min(font, room / best.widest), best.widest)
}

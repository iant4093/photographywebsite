// Used by the build only (vite.config.js): shader text without its comments,
// blank lines and indents.
// A directive (#ifdef and the like) needs a line of its own: a piece that begins
// or ends with one keeps the line break before or after it, or it runs into
// whatever the piece is put beside. In development it never did.
export function squeezeShaderText(raw, afterExpression = false, beforeExpression = false, build = true) {
    const lines = raw.split('\n')
    const kept = []
    lines.forEach((line, index) => {
        const first = index === 0 && afterExpression
        const last = index === lines.length - 1 && beforeExpression
        if (!last && !line.trimStart().startsWith('#')) line = line.replace(/\/\/.*$/, '')
        if (!first) line = line.trimStart()
        if (!last) line = line.trimEnd()
        if (line || first || last || !build) kept.push(line)
    })
    const text = kept.join('\n')
    const before = build && !afterExpression && !lines[0].trim() && text.startsWith('#') ? '\n' : ''
    const after = build && !beforeExpression && !lines.at(-1).trim() && kept.at(-1)?.startsWith('#') ? '\n' : ''
    return before + text + after
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { MUSEUM_ROOM_CHARACTERS } from '../../utils/museumRoomCharacter'
import {
    museumMapEmblem, museumMapHeading, museumMapNeedsRecentre, museumMapProject, museumMapSheet, museumMapSpace, museumMapVisitorStyle,
    placeMuseumVisitorNames,
} from '../../utils/museumMap'

const TICK_MS = 100
const ROSTER_MS = 1000
// Printed like the plan in a museum's own guide: ink and flat colours on cream paper.
const INK = '#3a281a'
const ACCENT = '#8f3a24'
const FLOOR = { hall: '#f4ead3', room: '#e6d3ae' }
const TINTS = { crimson: '#dda79a', green: '#b3c9a2', blue: '#a9bbd8', plum: '#cfaecb', teal: '#a5cbc9', ochre: '#e4c587', slate: '#b9c4cd', midnight: '#a3a8d6' }
const floorTint = floor => (floor.character ? TINTS[MUSEUM_ROOM_CHARACTERS[floor.character]?.dye ?? 'crimson'] : floor.dye !== undefined ? TINTS[floor.dye ?? 'crimson'] : FLOOR[floor.tone] ?? FLOOR.hall)

// A little emblem of each room's subject, about `r` across, in ink.
const EMBLEMS = {
    archive(c, r) { c.strokeRect(-r * 0.8, -r * 0.45, r * 1.6, r * 1.05); c.beginPath(); c.arc(0, r * 0.08, r * 0.34, 0, 7); c.stroke(); c.fillRect(-r * 0.3, -r * 0.7, r * 0.6, r * 0.25) },
    nature(c, r) { c.beginPath(); c.moveTo(-r, r * 0.7); c.lineTo(-r * 0.25, -r * 0.65); c.lineTo(r * 0.15, 0); c.lineTo(r * 0.4, -r * 0.35); c.lineTo(r, r * 0.7); c.closePath(); c.stroke(); c.beginPath(); c.arc(r * 0.65, -r * 0.7, r * 0.18, 0, 7); c.fill() },
    city(c, r) { for (const [x, tall] of [[-0.85, 0.7], [-0.4, 1.3], [0.05, 0.95], [0.5, 1.55]]) c.fillRect(x * r, r * 0.7 - tall * r, r * 0.36, tall * r) },
    people(c, r) { for (const [x, s] of [[-0.4, 1], [0.42, 0.85]]) { c.beginPath(); c.arc(x * r, -r * 0.4 * s, r * 0.27 * s, 0, 7); c.fill(); c.beginPath(); c.ellipse(x * r, r * 0.72, r * 0.42 * s, r * 0.72 * s, 0, Math.PI, 0); c.fill() } },
    sea(c, r) { for (const y of [0.25, 0.65]) { c.beginPath(); for (let x = -1; x <= 1.01; x += 0.1) c[x === -1 ? 'moveTo' : 'lineTo'](x * r, y * r + Math.sin(x * 9) * r * 0.12); c.stroke() } c.beginPath(); c.moveTo(-r * 0.05, 0); c.lineTo(-r * 0.05, -r * 0.95); c.lineTo(r * 0.6, 0); c.closePath(); c.fill() },
    occasions(c, r) { c.beginPath(); for (let p = 0; p < 10; p += 1) { const a = p * Math.PI / 5 - Math.PI / 2; const d = r * (p % 2 ? 0.4 : 0.95); c[p ? 'lineTo' : 'moveTo'](Math.cos(a) * d, Math.sin(a) * d) } c.closePath(); c.fill() },
    night(c, r) { c.beginPath(); c.arc(-r * 0.1, r * 0.08, r * 0.78, 0.35, 5.2); c.arc(r * 0.22, -r * 0.18, r * 0.62, 4.75, 0.75, true); c.closePath(); c.fill(); c.beginPath(); for (let p = 0; p < 8; p += 1) { const a = p * Math.PI / 4; const d = r * (p % 2 ? 0.1 : 0.34); c[p ? 'lineTo' : 'moveTo'](r * 0.55 + Math.cos(a) * d, -r * 0.45 + Math.sin(a) * d) } c.closePath(); c.fill() },
    climbing(c, r) { c.beginPath(); c.moveTo(-r * 0.6, r * 0.8); c.lineTo(r * 0.35, -r * 0.6); c.stroke(); c.beginPath(); c.moveTo(-r * 0.35, -r * 0.72); c.quadraticCurveTo(r * 0.45, -r * 0.95, r * 0.95, -r * 0.05); c.stroke() },
}

// Visitor bodies drawn in the scene, read where MuseumLocalVisitors leaves
// them: a holder named by visitor id around a 'visitor-model' whose userData
// says whether it stands in this space and which avatar it wears. The
// player's own third-person body ('self') is the arrow, not a dot.
function findVisitorModels(scene) {
    const models = []
    scene?.traverse(object => {
        if (object.name === 'visitor-model' && object.parent?.name && object.parent.name !== 'self') models.push(object)
    })
    return models
}

function sizeCanvas(canvas, width, height, dpr) {
    const pixelWidth = Math.round(width * dpr)
    const pixelHeight = Math.round(height * dpr)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
    }
    // A key under the plan leaves it less than the whole frame.
    canvas.style.height = `${height}px`
    const context = canvas.getContext('2d')
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, width, height)
    return context
}

function shapePath(context, view, item) {
    context.beginPath()
    if (item.shape === 'polygon') {
        for (const loop of item.loops) {
            loop.forEach(([x, z], index) => {
                const point = museumMapProject(view, x, z)
                if (index) context.lineTo(point.x, point.y)
                else context.moveTo(point.x, point.y)
            })
            context.closePath()
        }
        return
    }
    // Three's rotation.y carries local (x, z) to world (x cos + z sin, -x sin + z cos).
    const cosine = Math.cos(item.rotation)
    const sine = Math.sin(item.rotation)
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
        const localX = u * item.width / 2
        const localZ = v * item.depth / 2
        return museumMapProject(view, item.x + localX * cosine + localZ * sine, item.z - localX * sine + localZ * cosine)
    })
    corners.forEach((corner, index) => (index ? context.lineTo(corner.x, corner.y) : context.moveTo(corner.x, corner.y)))
    context.closePath()
}

const LABEL_FONTS = {
    room: (serif, size) => `italic 600 ${size}px ${serif}`,
    area: (serif, size) => `italic ${size - 1}px ${serif}`,
    number: () => '700 11px system-ui, sans-serif',
    key: serif => `italic 600 12.5px ${serif}`,
    exit: () => '600 12px system-ui, sans-serif',
    screen: () => '600 12px system-ui, sans-serif',
}
const LABEL_COLORS = { room: '#2a1a10', number: '#2a1a10', area: 'rgba(58, 40, 26, 0.85)', exit: ACCENT, screen: ACCENT }
const lineHeight = (kind, size) => (kind === 'room' ? size + 2 : kind === 'key' ? 13 : kind === 'number' ? 11 : 14)

// Returns what people's names must keep clear of: walls and emblems.
function drawPlan(canvas, space, { view, names, wall, bounds }, dpr, serif, fontSize) {
    const solid = []
    const solidBox = (a, b, by) => solid.push({ left: Math.min(a.x, b.x) - by, right: Math.max(a.x, b.x) + by, top: Math.min(a.y, b.y) - by, bottom: Math.max(a.y, b.y) + by })
    const context = sizeCanvas(canvas, view.width, view.height, dpr)
    const project = (x, z) => museumMapProject(view, x, z)
    for (const floor of space.floors) {
        const a = project(floor.minX, floor.minZ)
        const b = project(floor.maxX, floor.maxZ)
        // A soft shadow lifts the building off the paper.
        context.save()
        context.shadowColor = 'rgba(70, 44, 20, 0.35)'
        context.shadowBlur = 14
        context.shadowOffsetY = 4
        context.fillStyle = floorTint(floor)
        context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
        context.restore()
    }
    // The hall's long carpet, with its medallions.
    if (space.kind === 'gallery') {
        const hall = space.floors[0]
        const [a, b] = [project(-1.56, hall.minZ + 0.4), project(1.56, hall.maxZ - 0.4)]
        context.fillStyle = '#a63a3a'
        context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
        context.strokeStyle = '#d9b26a'
        context.lineWidth = Math.max(1, view.scale * 0.2)
        context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
        context.fillStyle = '#d9b26a'
        for (let z = hall.maxZ - 3; z > hall.minZ; z -= 6.2) {
            const at = project(0, z)
            const r = view.scale * 0.55
            context.beginPath(); context.moveTo(at.x, at.y - r); context.lineTo(at.x + r * 0.7, at.y); context.lineTo(at.x, at.y + r); context.lineTo(at.x - r * 0.7, at.y); context.fill()
        }
    }
    // Furniture and no-go ground stay quiet so walls, openings and people
    // stand out; merged outlines are clipped to the floor they stand on.
    context.save()
    context.beginPath()
    for (const floor of space.floors) {
        const a = project(floor.minX, floor.minZ)
        const b = project(floor.maxX, floor.maxZ)
        context.rect(a.x, a.y, b.x - a.x, b.y - a.y)
    }
    context.clip()
    context.lineWidth = 1
    for (const item of space.voids) {
        shapePath(context, view, item)
        context.fillStyle = 'rgba(88, 62, 36, 0.34)'
        context.fill('evenodd')
    }
    for (const item of space.furniture) {
        shapePath(context, view, item)
        context.fillStyle = item.kind === 'desk' ? '#9a6a3c' : '#c79f6c'
        context.strokeStyle = 'rgba(58, 40, 26, 0.55)'
        context.fill('evenodd')
        context.stroke()
    }
    context.restore()
    context.strokeStyle = INK
    context.lineWidth = wall
    context.lineCap = 'square'
    context.beginPath()
    for (const [x1, z1, x2, z2] of space.walls) {
        const a = project(x1, z1)
        const b = project(x2, z2)
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
        solidBox(a, b, wall / 2 + 1)
    }
    context.stroke()
    // Doors and frames as gold bars along their wall; a room's doorway is a
    // dashed threshold across the gap the walls leave.
    context.lineCap = 'butt'
    for (const door of space.doors) {
        const half = door.width / 2
        // Album and print frames: a faint line just inside the wall, no label.
        const frame = door.kind === 'album' || door.kind === 'print'
        const inset = frame ? 4 / view.scale : 0
        const x = door.x + (door.nx ?? 0) * inset
        const z = door.z + (door.nz ?? 0) * inset
        const a = door.along === 'x' ? project(x - half, z) : project(x, z - half)
        const b = door.along === 'x' ? project(x + half, z) : project(x, z + half)
        context.strokeStyle = door.kind === 'room' ? 'rgba(143, 58, 36, 0.8)' : frame ? '#b07a2c' : ACCENT
        context.lineWidth = door.kind === 'room' ? 1.5 : frame ? 3 : 4
        context.setLineDash(door.kind === 'room' ? [4, 4] : [])
        context.beginPath()
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
        context.stroke()
        if (door.kind === 'exit') {
            const centre = project(door.x, door.z)
            context.fillStyle = ACCENT
            context.beginPath()
            context.arc(centre.x, centre.y, 4.5, 0, Math.PI * 2)
            context.fill()
        }
    }
    context.setLineDash([])

    for (const floor of space.floors) {
        if (!floor.character) continue
        const spot = museumMapEmblem(space, floor, view.scale)
        if (!spot) continue
        const at = project(spot.x, spot.z)
        const r = spot.radius
        solidBox(at, at, r)
        context.save()
        context.translate(at.x, at.y)
        context.strokeStyle = context.fillStyle = 'rgba(58, 40, 26, 0.78)'
        context.lineWidth = 1.6
        context.lineJoin = context.lineCap = 'round'
        EMBLEMS[floor.character]?.(context, r)
        context.restore()
    }

    // The names, all on the paper outside the walls.
    const origin = project(0, 0)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const { kind, lines, x, y, line } of names) {
        context.font = LABEL_FONTS[kind](serif, fontSize)
        context.fillStyle = LABEL_COLORS[kind]
        const step = lineHeight(kind, fontSize)
        lines.forEach((text, index) => context.fillText(text, origin.x + x, origin.y + y + (index - (lines.length - 1) / 2) * step))
        if (!line) continue
        context.strokeStyle = 'rgba(58, 40, 26, 0.75)'
        context.lineWidth = 1
        context.beginPath()
        line.forEach((point, index) => context[index ? 'lineTo' : 'moveTo'](origin.x + point.x, origin.y + point.y))
        context.stroke()
        for (let index = 1; index < line.length; index += 1) {
            solidBox({ x: origin.x + line[index - 1].x, y: origin.y + line[index - 1].y }, { x: origin.x + line[index].x, y: origin.y + line[index].y }, 1)
        }
        if (kind !== 'area' && kind !== 'screen') continue
        context.beginPath()
        context.arc(origin.x + line[0].x, origin.y + line[0].y, 2.2, 0, 7)
        context.fill()
    }
    // A plan that continues past the window fades out at that edge.
    const fade = (x, y, w, h, fromX, fromY, toX, toY) => {
        const gradient = context.createLinearGradient(fromX, fromY, toX, toY)
        gradient.addColorStop(0, 'rgba(236, 223, 196, 1)')
        gradient.addColorStop(1, 'rgba(236, 223, 196, 0)')
        context.fillStyle = gradient
        context.fillRect(x, y, w, h)
    }
    const [a, b] = [project(bounds.minX, bounds.minZ), project(bounds.maxX, bounds.maxZ)]
    if (view.windowedZ) {
        if (Math.min(a.y, b.y) < 0) fade(0, 0, view.width, 26, 0, 0, 0, 26)
        if (Math.max(a.y, b.y) > view.height) fade(0, view.height - 26, view.width, 26, 0, view.height, 0, view.height - 26)
    }
    if (view.windowedX) {
        if (Math.min(a.x, b.x) < 0) fade(0, 0, 26, view.height, 0, 0, 26, 0)
        if (Math.max(a.x, b.x) > view.width) fade(view.width - 26, 0, 26, view.height, view.width, 0, view.width - 26, 0)
    }
    return solid
}

function drawMarkers(canvas, view, dpr, player, visitors, solid, sides) {
    const context = sizeCanvas(canvas, view.width, view.height, dpr)
    const dots = visitors.map(visitor => ({ ...visitor, ...museumMapProject(view, visitor.x, visitor.z) }))
    for (const dot of dots) {
        context.beginPath()
        context.arc(dot.x, dot.y, 6.5, 0, Math.PI * 2)
        context.fillStyle = dot.color
        context.fill()
        context.lineWidth = 2
        context.strokeStyle = INK
        context.stroke()
    }
    const self = player ? museumMapProject(view, player.x, player.z) : null
    context.font = '600 11px system-ui, sans-serif'
    const labels = placeMuseumVisitorNames(dots, text => ({ width: context.measureText(text).width + 4, height: 13 }),
        { width: view.width, height: view.height, sides,
            taken: self ? [...solid, { left: self.x - 14, right: self.x + 14, top: self.y - 14, bottom: self.y + 14 }] : solid })
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    for (const label of labels) {
        context.lineWidth = 4
        context.strokeStyle = 'rgba(250, 243, 226, 0.95)'
        context.strokeText(label.name, label.x, label.y)
        context.fillStyle = INK
        context.fillText(label.name, label.x, label.y)
    }
    if (!self) return
    context.save()
    context.translate(self.x, self.y)
    context.rotate(player.heading)
    // What you are facing: a fan of light ahead of the arrow.
    const sight = context.createRadialGradient(0, 0, 6, 0, 0, 46)
    sight.addColorStop(0, 'rgba(206, 62, 34, 0.5)')
    sight.addColorStop(1, 'rgba(206, 62, 34, 0)')
    context.fillStyle = sight
    context.beginPath(); context.moveTo(0, 0); context.arc(0, 0, 46, -0.62, 0.62); context.closePath(); context.fill()
    context.beginPath(); context.arc(0, 0, 12.5, 0, Math.PI * 2)
    context.fillStyle = '#fdf6e6'
    context.fill()
    context.lineWidth = 1.5
    context.strokeStyle = INK
    context.stroke()
    context.beginPath()
    context.moveTo(11, 0)
    context.lineTo(-7, 7)
    context.lineTo(-3.5, 0)
    context.lineTo(-7, -7)
    context.closePath()
    context.fillStyle = '#c33a1e'
    context.fill()
    context.restore()
}

// The M map overlay. Mounted only while open: every 100 ms it reads the
// player's camera and the visitor bodies in this space and redraws the
// marker layer; the plan layer is redrawn only when the space, the panel
// size or (for a following window) the window changes.
// `ahead`: painted once, too faint to be seen, before anybody asks for it (MuseumPromptsAhead).
export default function MuseumMap({ world, three, touchMode = false, ahead = false, onClose }) {
    const space = useMemo(() => museumMapSpace(world), [world])
    const dialog = useRef(null)
    const frame = useRef(null)
    const planCanvas = useRef(null)
    const markerCanvas = useRef(null)
    const compass = useRef(null)
    const [present, setPresent] = useState([])
    const [key, setKey] = useState(null)

    useEffect(() => {
        if (ahead) return undefined
        const element = dialog.current
        const previous = document.activeElement
        element?.focus({ preventScroll: true })
        return () => {
            if (!previous?.isConnected) return
            if (element?.contains(document.activeElement) || document.activeElement === document.body) previous.focus?.({ preventScroll: true })
        }
    }, [ahead])

    useEffect(() => {
        if (!space) return undefined
        const serif = getComputedStyle(dialog.current).getPropertyValue('--font-serif').trim() || 'Georgia, serif'
        let view = null
        let solid = []
        const sides = new Map()
        let size = ''
        let models = []
        let rosterAt = -Infinity
        let shown = ''
        const tick = () => {
            const box = frame.current
            const state = three?.current?.()
            if (!box || !planCanvas.current || !markerCanvas.current) return
            // On a desktop the sheet is cut to the plan: ask what there could be, not what there is.
            const most = touchMode ? box.clientWidth : Math.min(1240, window.innerWidth - 40) - (dialog.current.clientWidth - box.clientWidth)
            const width = Math.floor(most)
            const height = Math.floor(box.clientHeight)
            if (width < 40 || height < 40) return
            const dpr = Math.min(3, window.devicePixelRatio || 1)
            const camera = state?.camera
            let player = null
            if (camera) {
                // The camera's forward (-z) turned by its quaternion; it has no parent.
                const { x, y, z, w } = camera.quaternion
                player = { x: camera.position.x, z: camera.position.z,
                    forwardX: -2 * (x * z + w * y), forwardZ: -(1 - 2 * (x * x + y * y)) }
            }
            const nextSize = `${width}x${height}@${dpr}`
            if (nextSize !== size || !view || (player && museumMapNeedsRecentre(view, player.x, player.z))) {
                size = nextSize
                const fontSize = width < 440 ? 13.5 : 16
                const pen = planCanvas.current.getContext('2d')
                const sheet = museumMapSheet(space, width, height, (lines, { kind }) => {
                    pen.font = LABEL_FONTS[kind](serif, fontSize)
                    return { width: Math.max(...lines.map(line => pen.measureText(line).width)) + 4, height: lines.length * lineHeight(kind, fontSize) }
                }, player)
                view = sheet.view
                if (!touchMode) {
                    view.width = Math.min(width, Math.max(560, Math.ceil(sheet.size.width)))
                    dialog.current.style.width = `${view.width + dialog.current.offsetWidth - box.clientWidth}px`
                }
                solid = drawPlan(planCanvas.current, space, sheet, dpr, serif, fontSize)
                setKey(sheet.key)
                const [right, bottom] = sheet.corner ?? []
                compass.current.style.cssText = sheet.corner ? `${right ? 'right' : 'left'}:.8rem;${bottom ? `top:${view.height - 62}px` : 'top:.8rem'}` : 'display:none'
                compass.current.classList.toggle('museum-map-compass--turned', view.turned)
            }
            if (player) player.heading = museumMapHeading(player.forwardX, player.forwardZ, view.turned)
            const now = performance.now()
            if (now - rosterAt > ROSTER_MS || models.some(model => !model.parent?.parent)) {
                rosterAt = now
                models = findVisitorModels(state?.scene)
            }
            const visitors = []
            for (const model of models) {
                if (!model.userData.inSpace) continue
                visitors.push({ id: model.parent.name, x: model.position.x, z: model.position.z, ...museumMapVisitorStyle(model.userData.avatar) })
            }
            drawMarkers(markerCanvas.current, view, dpr, player, visitors, solid, sides)
            const names = visitors.map(visitor => visitor.name).sort().join('|')
            if (names !== shown) {
                shown = names
                setPresent(visitors.map(({ id, name, color }) => ({ id, name, color })))
            }
        }
        tick()
        const timer = window.setInterval(tick, TICK_MS)
        return () => window.clearInterval(timer)
    }, [space, three, touchMode])

    if (!space) return null
    const others = present.length
    // With the pointer locked the browser spends Esc on the lock (which pauses).
    const pointerLocked = Boolean(document.pointerLockElement)
    return (
        <div ref={dialog} className={`museum-map${touchMode ? ' museum-map--touch' : ''}${ahead ? ' museum-map--ahead' : ''}`} aria-hidden={ahead || undefined} inert={ahead} role="dialog" aria-modal="false"
            aria-labelledby="museum-map-title" aria-describedby="museum-map-summary" tabIndex={-1}>
            <header className="museum-map-header">
                <div>
                    <span className="museum-map-kicker">Map · {space.subtitle}</span>
                    <h2 id="museum-map-title">{space.title}</h2>
                </div>
                <button type="button" className="museum-map-close" onClick={onClose} aria-label="Close map"
                    aria-keyshortcuts={touchMode ? undefined : 'M Escape'}>
                    {!touchMode && <kbd>M</kbd>}
                    <span aria-hidden="true">×</span>
                </button>
            </header>
            <div ref={frame} className="museum-map-plan">
                <canvas ref={planCanvas} aria-hidden="true" />
                <canvas ref={markerCanvas} aria-hidden="true" />
                <svg ref={compass} className="museum-map-compass" viewBox="0 0 40 40" aria-hidden="true">
                    <circle cx="20" cy="22" r="13" />
                    <path className="museum-map-compass-minor" d="M7 22 L20 19 L33 22 L20 25 Z" />
                    <path d="M20 8 L23.4 22 L16.6 22 Z" />
                    <path className="museum-map-compass-south" d="M20 36 L23.4 22 L16.6 22 Z" />
                    <text x="20" y="6.5">N</text>
                </svg>
                {key && (
                    <div className="museum-map-names" style={{ top: key.top, height: key.height }}>
                        <ol style={{ columnCount: key.columns }}>{key.names.map((name, index) => <li key={index}><b>{index + 1}</b>{name}</li>)}</ol>
                    </div>
                )}
            </div>
            <footer className="museum-map-legend">
                <span><i className="museum-map-key museum-map-key--you" aria-hidden="true" />You</span>
                {present.slice(0, 6).map(visitor => (
                    <span key={visitor.id}><i className="museum-map-key" style={{ background: visitor.color }} aria-hidden="true" />{visitor.name}</span>
                ))}
                {others > 6 && <span>+{others - 6} more</span>}
                {!others && <span className="museum-map-quiet">No one else is in this space</span>}
                {!touchMode && <span className="museum-map-hint"><kbd>M</kbd> {pointerLocked ? 'to close' : <>or <kbd>Esc</kbd> to close</>}</span>}
            </footer>
            <p id="museum-map-summary" className="museum-visually-hidden">
                {`Floor plan of ${space.title}. `}
                {others ? `${others} other ${others === 1 ? 'visitor is' : 'visitors are'} here: ${present.map(visitor => visitor.name).join(', ')}.`
                    : 'No other visitors are here.'}
            </p>
        </div>
    )
}

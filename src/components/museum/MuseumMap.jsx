import { useEffect, useMemo, useRef, useState } from 'react'
import {
    museumMapHeading, museumMapNeedsRecentre, museumMapProject, museumMapSpace, museumMapView, museumMapVisitorStyle,
    placeMuseumMapLabels,
} from '../../utils/museumMap'

const TICK_MS = 100
const ROSTER_MS = 1000
const FLOOR = { hall: 'rgba(238, 232, 220, 0.075)', room: 'rgba(197, 154, 106, 0.13)' }
const GOLD = '#d5ad89'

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
    room: serif => `italic 600 14px ${serif}`,
    area: serif => `italic 13px ${serif}`,
    exit: () => '600 11px system-ui, sans-serif',
    screen: () => '600 11px system-ui, sans-serif',
}
const LABEL_COLORS = { room: '#f3e9d8', area: 'rgba(238, 232, 220, 0.55)', exit: GOLD, screen: GOLD }

function drawPlan(canvas, space, view, dpr, serif) {
    const context = sizeCanvas(canvas, view.width, view.height, dpr)
    const project = (x, z) => museumMapProject(view, x, z)
    for (const floor of space.floors) {
        const a = project(floor.minX, floor.minZ)
        const b = project(floor.maxX, floor.maxZ)
        context.fillStyle = FLOOR[floor.tone] ?? FLOOR.hall
        context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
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
        context.fillStyle = 'rgba(8, 6, 5, 0.5)'
        context.fill('evenodd')
    }
    for (const item of space.furniture) {
        shapePath(context, view, item)
        context.fillStyle = item.kind === 'desk' ? 'rgba(197, 154, 106, 0.26)' : 'rgba(238, 232, 220, 0.09)'
        context.strokeStyle = 'rgba(238, 232, 220, 0.2)'
        context.fill('evenodd')
        context.stroke()
    }
    context.restore()
    context.strokeStyle = '#e3d6c0'
    context.lineWidth = Math.min(4, Math.max(1.75, view.scale * 0.2))
    context.lineCap = 'square'
    context.beginPath()
    for (const [x1, z1, x2, z2] of space.walls) {
        const a = project(x1, z1)
        const b = project(x2, z2)
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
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
        context.strokeStyle = door.kind === 'room' ? 'rgba(213, 173, 137, 0.7)' : frame ? 'rgba(213, 173, 137, 0.38)' : GOLD
        context.lineWidth = door.kind === 'room' ? 1.5 : frame ? 2 : 4
        context.setLineDash(door.kind === 'room' ? [4, 4] : [])
        context.beginPath()
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
        context.stroke()
        if (door.kind === 'exit') {
            const centre = project(door.x, door.z)
            context.fillStyle = GOLD
            context.beginPath()
            context.arc(centre.x, centre.y, 4.5, 0, Math.PI * 2)
            context.fill()
        }
    }
    context.setLineDash([])

    const candidates = [
        ...space.labels.map(label => ({ ...project(label.x, label.z), text: label.text, kind: label.kind, priority: label.priority,
            nx: label.nx, ny: label.nz })),
        ...space.doors.map(door => ({ ...project(door.x, door.z), text: door.label, kind: door.kind, priority: door.priority,
            nx: door.nx, ny: door.nz })),
    ].filter(candidate => candidate.text && candidate.x > -40 && candidate.y > -40
        && candidate.x < view.width + 40 && candidate.y < view.height + 40)
    const measure = (text, candidate) => {
        context.font = LABEL_FONTS[candidate.kind](serif)
        return { width: context.measureText(text).width + 4, height: candidate.kind === 'room' ? 17 : 14 }
    }
    // The compass sits in the top right corner of the plan.
    const placed = placeMuseumMapLabels(candidates, measure, { width: view.width, height: view.height,
        taken: [{ left: view.width - 58, right: view.width, top: 0, bottom: 58 }] })
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    for (const label of placed) {
        context.font = LABEL_FONTS[label.kind](serif)
        context.lineWidth = 3
        context.strokeStyle = 'rgba(20, 17, 14, 0.85)'
        context.strokeText(label.text, label.x, label.y)
        context.fillStyle = LABEL_COLORS[label.kind]
        context.fillText(label.text, label.x, label.y)
    }
    // A plan that continues past the window fades out at that edge.
    const fade = (x, y, w, h, fromX, fromY, toX, toY) => {
        const gradient = context.createLinearGradient(fromX, fromY, toX, toY)
        gradient.addColorStop(0, 'rgba(23, 20, 17, 0.95)')
        gradient.addColorStop(1, 'rgba(23, 20, 17, 0)')
        context.fillStyle = gradient
        context.fillRect(x, y, w, h)
    }
    const edge = (world, axis) => (axis === 'x' ? project(world, 0).x : project(0, world).y)
    if (view.windowedZ) {
        if (edge(space.bounds.minZ, 'z') < 0) fade(0, 0, view.width, 26, 0, 0, 0, 26)
        if (edge(space.bounds.maxZ, 'z') > view.height) fade(0, view.height - 26, view.width, 26, 0, view.height, 0, view.height - 26)
    }
    if (view.windowedX) {
        if (edge(space.bounds.minX, 'x') < 0) fade(0, 0, 26, view.height, 0, 0, 26, 0)
        if (edge(space.bounds.maxX, 'x') > view.width) fade(view.width - 26, 0, 26, view.height, view.width, 0, view.width - 26, 0)
    }
}

function drawMarkers(canvas, view, dpr, player, visitors) {
    const context = sizeCanvas(canvas, view.width, view.height, dpr)
    const dots = visitors.map(visitor => ({ ...visitor, ...museumMapProject(view, visitor.x, visitor.z) }))
    for (const dot of dots) {
        context.beginPath()
        context.arc(dot.x, dot.y, 5.5, 0, Math.PI * 2)
        context.fillStyle = dot.color
        context.fill()
        context.lineWidth = 2
        context.strokeStyle = 'rgba(20, 17, 14, 0.9)'
        context.stroke()
    }
    const self = player ? museumMapProject(view, player.x, player.z) : null
    context.font = '600 11px system-ui, sans-serif'
    const labels = placeMuseumMapLabels(dots.map(dot => ({ x: dot.x, y: dot.y, text: dot.name, color: dot.color, nx: 1, ny: 0 })),
        text => ({ width: context.measureText(text).width + 4, height: 14 }),
        { width: view.width, height: view.height, gap: 8, shortLength: 8,
            taken: self ? [{ left: self.x - 11, right: self.x + 11, top: self.y - 11, bottom: self.y + 11 }] : [] })
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    for (const label of labels) {
        context.lineWidth = 3
        context.strokeStyle = 'rgba(20, 17, 14, 0.9)'
        context.strokeText(label.text, label.x, label.y)
        context.fillStyle = label.color
        context.fillText(label.text, label.x, label.y)
    }
    if (!self) return
    context.save()
    context.translate(self.x, self.y)
    context.beginPath()
    context.arc(0, 0, 12, 0, Math.PI * 2)
    context.fillStyle = 'rgba(244, 227, 193, 0.16)'
    context.fill()
    context.rotate(player.heading)
    context.beginPath()
    context.moveTo(11, 0)
    context.lineTo(-7, 7)
    context.lineTo(-3.5, 0)
    context.lineTo(-7, -7)
    context.closePath()
    context.fillStyle = '#fbf1de'
    context.fill()
    context.lineWidth = 1.75
    context.strokeStyle = '#2a211a'
    context.stroke()
    context.restore()
}

// The M map overlay. Mounted only while open: every 100 ms it reads the
// player's camera and the visitor bodies in this space and redraws the
// marker layer; the plan layer is redrawn only when the space, the panel
// size or (for a following window) the window changes.
export default function MuseumMap({ world, three, touchMode = false, onClose }) {
    const space = useMemo(() => museumMapSpace(world), [world])
    const dialog = useRef(null)
    const frame = useRef(null)
    const planCanvas = useRef(null)
    const markerCanvas = useRef(null)
    const [present, setPresent] = useState([])

    useEffect(() => {
        const element = dialog.current
        const previous = document.activeElement
        element?.focus({ preventScroll: true })
        return () => {
            if (!previous?.isConnected) return
            if (element?.contains(document.activeElement) || document.activeElement === document.body) previous.focus?.({ preventScroll: true })
        }
    }, [])

    useEffect(() => {
        if (!space) return undefined
        const serif = getComputedStyle(dialog.current).getPropertyValue('--font-serif').trim() || 'Georgia, serif'
        let view = null
        let size = ''
        let models = []
        let rosterAt = -Infinity
        let shown = ''
        const tick = () => {
            const box = frame.current
            const state = three?.current?.()
            if (!box || !planCanvas.current || !markerCanvas.current) return
            const width = Math.floor(box.clientWidth)
            const height = Math.floor(box.clientHeight)
            if (width < 40 || height < 40) return
            const dpr = Math.min(3, window.devicePixelRatio || 1)
            const camera = state?.camera
            let player = null
            if (camera) {
                // The camera's forward (-z) turned by its quaternion; it has no parent.
                const { x, y, z, w } = camera.quaternion
                player = { x: camera.position.x, z: camera.position.z,
                    heading: museumMapHeading(-2 * (x * z + w * y), -(1 - 2 * (x * x + y * y))) }
            }
            const nextSize = `${width}x${height}@${dpr}`
            if (nextSize !== size || !view || (player && museumMapNeedsRecentre(view, player.x, player.z))) {
                size = nextSize
                view = museumMapView(space.bounds, width, height, player, { minScale: space.minScale })
                drawPlan(planCanvas.current, space, view, dpr, serif)
            }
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
            drawMarkers(markerCanvas.current, view, dpr, player, visitors)
            const names = visitors.map(visitor => visitor.name).sort().join('|')
            if (names !== shown) {
                shown = names
                setPresent(visitors.map(({ id, name, color }) => ({ id, name, color })))
            }
        }
        tick()
        const timer = window.setInterval(tick, TICK_MS)
        return () => window.clearInterval(timer)
    }, [space, three])

    if (!space) return null
    const others = present.length
    // With the pointer locked the browser spends Esc on the lock (which pauses).
    const pointerLocked = Boolean(document.pointerLockElement)
    return (
        <div ref={dialog} className={`museum-map${touchMode ? ' museum-map--touch' : ''}`} role="dialog" aria-modal="false"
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
                <svg className="museum-map-compass" viewBox="0 0 40 40" aria-hidden="true">
                    <circle cx="20" cy="20" r="17" />
                    <path d="M20 6 L25 21 L20 18 L15 21 Z" />
                    <text x="20" y="33">N</text>
                </svg>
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
                {`Floor plan of ${space.title}, north up. `}
                {others ? `${others} other ${others === 1 ? 'visitor is' : 'visitors are'} here: ${present.map(visitor => visitor.name).join(', ')}.`
                    : 'No other visitors are here.'}
            </p>
        </div>
    )
}

// The canvas asked. Let go of, its context would be thrown away in the middle of
// the gallery's start, with the page standing still for a tenth of a second; kept,
// it is where the gallery's shaders are built ahead (museumKindling).
let asked = null
export const museumSpareCanvas = () => asked
export function supportsImmersiveGallery() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false
    try {
        const canvas = asked ??= document.createElement('canvas')
        // Three.js r163+ requires WebGL 2. Letting a WebGL-1-only browser
        // through this gate produces a renderer crash instead of the graceful
        // device message provided by the immersive-gallery route.
        return Boolean(canvas.getContext('webgl2'))
    } catch {
        return false
    }
}

export function isFirefoxBrowser() {
    return typeof navigator !== 'undefined' && /firefox\//i.test(navigator.userAgent || '')
}

export function usesTouchControls() {
    if (typeof window === 'undefined') return false
    return Boolean(window.matchMedia?.('(pointer: coarse)').matches)
        || (window.innerWidth < 900 && (navigator.maxTouchPoints || 0) > 0)
}

// How many ceiling lamps really light what is near them: what a shader has places for.
export const museumCeilingLamps = touch => (touch || isFirefoxBrowser() ? 1 : 2)

export const DEFAULT_MUSEUM_PREFERENCES = Object.freeze({
    sensitivity: 1,
    bobStrength: 0.24,
    fov: 66,
    footstepVolume: 0.7,
    roomSoundVolume: 0.6,
})

export function normalizeMuseumPreferences(value = {}) {
    const numberOr = (candidate, fallback) => (
        Number.isFinite(Number(candidate)) ? Number(candidate) : fallback
    )
    return {
        sensitivity: Math.min(1.8, Math.max(0.45, numberOr(value.sensitivity, DEFAULT_MUSEUM_PREFERENCES.sensitivity))),
        bobStrength: Math.min(1, Math.max(0, numberOr(value.bobStrength, DEFAULT_MUSEUM_PREFERENCES.bobStrength))),
        fov: Math.min(82, Math.max(56, numberOr(value.fov, DEFAULT_MUSEUM_PREFERENCES.fov))),
        footstepVolume: Math.min(1, Math.max(0, numberOr(value.footstepVolume, DEFAULT_MUSEUM_PREFERENCES.footstepVolume))),
        roomSoundVolume: Math.min(1, Math.max(0, numberOr(value.roomSoundVolume, DEFAULT_MUSEUM_PREFERENCES.roomSoundVolume))),
    }
}

export function readMuseumPreferences(storage, key) {
    try {
        return normalizeMuseumPreferences(JSON.parse(storage?.getItem(key) || '{}'))
    } catch {
        return { ...DEFAULT_MUSEUM_PREFERENCES }
    }
}

export function persistMuseumPreferences(storage, key, preferences) {
    try {
        storage?.setItem(key, JSON.stringify(normalizeMuseumPreferences(preferences)))
        return true
    } catch {
        return false
    }
}

export function sampleBakedWallIrradiance({
    horizontal = 0,
    vertical = 0,
    width = 1,
    height = 1,
    mode = 'room',
    phase = 0,
    fixtures = [],
} = {}) {
    const safeWidth = Math.max(0.001, Math.abs(width))
    const safeHeight = Math.max(0.001, Math.abs(height))
    const normalizedX = Math.min(1, Math.abs(horizontal) / (safeWidth / 2))
    const normalizedY = Math.min(1, Math.max(0, (vertical + (safeHeight / 2)) / safeHeight))
    const lowerBounce = 1 - Math.min(1, normalizedY / 0.58)
    const crownOcclusion = Math.max(0, (normalizedY - 0.72) / 0.28)
    const edgeOcclusion = Math.max(0, (normalizedX - 0.78) / 0.22)
    const fixtureSpacing = mode === 'hall' ? 7.9 : Math.max(3.6, safeWidth / 3.2)
    const fixtureWave = 0.5 + (Math.cos(((horizontal / fixtureSpacing) + phase) * Math.PI * 2) * 0.5)
    const analyticPool = Math.pow(fixtureWave, mode === 'hall' ? 3.1 : 2.45)
    const fixtureRadius = mode === 'hall' ? 2.5 : 1.9
    const measuredPool = fixtures.reduce((total, fixture) => {
        const distance = Math.abs(horizontal - Number(fixture || 0)) / fixtureRadius
        return total + Math.exp(-0.5 * distance * distance)
    }, 0)
    const fixturePool = (fixtures.length ? Math.min(1, measuredPool) : analyticPool)
        * Math.pow(Math.max(0, 1 - Math.abs(normalizedY - 0.64) / 0.58), 1.35)
    const centralLift = Math.max(0, 1 - (normalizedX * normalizedX))

    // Bake warm fixture pools against a slightly cooler interstitial bounce.
    // This is sampled only while building wall vertices, so the stronger
    // warm/cool separation adds no lights, textures, or fragment work.
    const base = 0.60
        + (lowerBounce * 0.075)
        + (fixturePool * (mode === 'hall' ? 0.30 : 0.29))
        + (centralLift * 0.035)
        - (crownOcclusion * 0.065)
        - (edgeOcclusion * 0.045)
    const warmth = lowerBounce * 0.052 + fixturePool * 0.10
    const coolBounce = (1 - fixturePool) * (1 - lowerBounce) * 0.03

    return [
        Math.min(1, Math.max(0.48, base + warmth)),
        Math.min(1, Math.max(0.48, base + (warmth * 0.48) + coolBounce * 0.45)),
        Math.min(1, Math.max(0.46, base - (warmth * 0.28) + coolBounce)),
    ]
}

export function sampleBakedVaultIrradiance({ x = 0, z = 0, halfWidth = 4.8, fixtures = [] } = {}) {
    const edge = Math.min(1, Math.abs(x) / Math.max(0.01, halfWidth))
    // Broad opaline bounce reaches the crown above each chandelier. The warm
    // pools and cooler spaces between them are authored once into vertices.
    const pool = Math.min(1, fixtures.reduce((total, fixtureZ) => (
        total + Math.exp(-0.5 * (((z - fixtureZ) / 3.1) ** 2 + (x / 3.2) ** 2))
    ), 0))
    const base = 0.43 + pool * 0.39 - edge ** 4 * 0.07
    return [base + pool * 0.14, base + pool * 0.048, base + (1 - pool) * 0.09 - pool * 0.065]
}

function floorShadowBounds(occluder) {
    const radius = Math.max(0.18, Number(occluder?.radius) || 0.7)
    const radiusX = Math.max(0.18, Number(occluder?.radiusX) || radius)
    const radiusZ = Math.max(0.18, Number(occluder?.radiusZ) || radius)
    const rotation = Number(occluder?.rotationY) || 0
    const cosine = Math.cos(rotation)
    const sine = Math.sin(rotation)
    return {
        across: Number(occluder?.across) || 0, along: Number(occluder?.along) || 0,
        radiusX, radiusZ, cosine, sine,
        extentX: Math.abs(cosine) * radiusX + Math.abs(sine) * radiusZ,
        extentZ: Math.abs(sine) * radiusX + Math.abs(cosine) * radiusZ,
        feather: Math.min(0.35, Math.max(0.2, Number(occluder?.feather) || 0.28)),
        strength: Math.min(0.18, Math.max(0, Number(occluder?.strength) || 0.1)),
    }
}

export function sampleBakedFloorIrradiance({ occluders = [], ...sample } = {}) {
    return sampleFloorLighting(sample, occluders.map(floorShadowBounds))
}

// The lamps' light at one place along their row.
function floorPool(fixtureAxis, { width = 1, mode = 'room', fixtures = [] }) {
    if (!fixtures.length) return 0.5 + (Math.cos((fixtureAxis / (mode === 'hall' ? 8.25 : Math.max(2.8, width / 3))) * Math.PI) * 0.5)
    const fixtureRadius = mode === 'hall' ? 3.4 : 2.65
    let measured = 0
    for (const fixture of fixtures) {
        const distance = Math.abs(fixtureAxis - Number(fixture || 0)) / fixtureRadius
        measured += Math.exp(-0.5 * distance * distance)
    }
    return Math.min(1, measured)
}

function sampleFloorLighting({
    across = 0,
    along = 0,
    width = 1,
    depth = 1,
    mode = 'room',
    fixtures = [],
}, shadows, pool = floorPool(mode === 'hall' ? along : across, { width, mode, fixtures })) {
    const halfWidth = Math.max(0.001, Math.abs(width) / 2)
    const halfDepth = Math.max(0.001, Math.abs(depth) / 2)
    const acrossRatio = Math.min(1, Math.abs(across) / halfWidth)
    const alongRatio = Math.min(1, Math.abs(along) / halfDepth)
    const edgeBounce = mode === 'hall'
        ? Math.max(0, (acrossRatio - 0.28) / 0.72)
        : Math.max(0, (alongRatio - 0.34) / 0.66)
    const fixturePool = pool * (mode === 'hall' ? 0.6 + 0.4 * Math.exp(-0.5 * (across / 2.6) ** 2) : 1)
    const centerRatio = mode === 'hall' ? acrossRatio : Math.min(1, Math.abs(across) / halfWidth)
    const centralLift = Math.max(0, 1 - ((Math.max(0, centerRatio - 0.12)) / 0.8))
    const contactOcclusion = Math.min(0.19, shadows.reduce((total, shadow) => {
        const { radiusX, radiusZ, cosine, sine, strength, feather } = shadow
        const dx = across - shadow.across
        const dz = along - shadow.along
        if (Math.abs(dx) > shadow.extentX + feather) return total
        const localX = (dx * cosine) + (dz * sine)
        const localZ = (-dx * sine) + (dz * cosine)
        const normalizedX = Math.abs(localX) / radiusX
        const normalizedZ = Math.abs(localZ) / radiusZ
        const outsideX = Math.max(0, Math.abs(localX) - radiusX)
        const outsideZ = Math.max(0, Math.abs(localZ) - radiusZ)
        const outsideDistance = Math.hypot(outsideX, outsideZ)
        const insideDistance = Math.min(1, Math.max(normalizedX, normalizedZ))
        // An oriented rounded-rectangle footprint keeps the full underside of
        // a long bench or desk grounded, then feathers a fixed number of world
        // metres beyond its silhouette. Using normalized distance here made a
        // large desk cast a metre-wide baked halo while small plants faded in
        // only a few centimetres. Plants retain a near-circular footprint by
        // simply using equal radii.
        const footprint = outsideDistance > 0
            ? (() => {
                const remaining = Math.max(0, 1 - (outsideDistance / feather))
                return remaining * remaining * (3 - (2 * remaining))
            })()
            : 1 - (0.14 * Math.pow(insideDistance, 4))
        return total + (footprint * strength)
    }, 0))
    const base = 0.64
        + (edgeBounce * 0.09)
        + (fixturePool * 0.24)
        + (centralLift * 0.04)
        - contactOcclusion

    return [
        Math.min(1, base + (edgeBounce * 0.045) + fixturePool * 0.06),
        Math.min(1, base + (edgeBounce * 0.018) + fixturePool * 0.017),
        Math.min(1, base - (edgeBounce * 0.025) - fixturePool * 0.025),
    ]
}

export const MAX_BAKED_FLOOR_GRID_VERTICES = 23_000
export const MAX_BAKED_FLOOR_GRID_INDICES = 138_000

export function buildBakedFloorGrid({
    width = 1,
    depth = 1,
    mode = 'room',
    fixtures = [],
    occluders = [],
    tolerance = 0.011,
} = {}) {
    const safeWidth = Math.max(0.001, Math.abs(Number(width) || 1))
    const safeDepth = Math.max(0.001, Math.abs(Number(depth) || 1))
    const halfWidth = safeWidth / 2
    const halfDepth = safeDepth / 2
    const shadows = occluders.map(floorShadowBounds)
    const axisSamples = (span, maximumStep, axis) => {
        const halfSpan = span / 2
        const segments = Math.max(2, Math.ceil(span / maximumStep))
        const regular = Array.from({ length: segments + 1 }, (_, index) => (
            -halfSpan + ((span * index) / segments)
        ))
        const critical = [-halfSpan, halfSpan]
        shadows.forEach(shadow => {
            const center = axis === 'x' ? shadow.across : shadow.along
            const projectedRadius = axis === 'x' ? shadow.extentX : shadow.extentZ
            const { feather } = shadow
            ;[
                center - projectedRadius - feather,
                center - projectedRadius,
                center,
                center + projectedRadius,
                center + projectedRadius + feather,
            ].forEach(value => {
                critical.push(Math.min(halfSpan, Math.max(-halfSpan, value)))
            })
        })
        const uniqueCritical = [...new Set(critical.map(value => Number(value.toFixed(4))))]
            .sort((left, right) => left - right)
        const criticalKeys = new Set(uniqueCritical)
        const optional = [...new Set(regular.map(value => Number(value.toFixed(4))))]
            .filter(value => !criticalKeys.has(value))
            .sort((left, right) => left - right)
        return {
            critical: uniqueCritical,
            optional,
            values: [...new Set([...uniqueCritical, ...optional])]
                .sort((left, right) => left - right),
        }
    }

    const selectAxisValues = (axis, targetCount) => {
        if (axis.values.length <= targetCount) return axis.values
        const remaining = Math.max(0, targetCount - axis.critical.length)
        if (!remaining) return axis.critical
        const selected = Array.from({ length: remaining }, (_, index) => {
            const ratio = remaining === 1 ? 0.5 : index / (remaining - 1)
            return axis.optional[Math.round(ratio * (axis.optional.length - 1))]
        }).filter(Number.isFinite)
        return [...new Set([...axis.critical, ...selected])]
            .sort((left, right) => left - right)
    }

    // Regular metre-scale samples describe broad bounce, while exact center,
    // silhouette, and fixed-feather coordinates preserve prop grounding. The
    // returned arrays are renderer-agnostic so their finiteness and budget can
    // be regression-tested without creating a WebGL context.
    const xAxis = axisSamples(safeWidth, mode === 'hall' ? 0.92 : 0.78, 'x')
    const zAxis = axisSamples(safeDepth, mode === 'hall' ? 1.28 : 0.92, 'z')
    let targetX = xAxis.values.length
    let targetZ = zAxis.values.length
    if (targetX * targetZ > MAX_BAKED_FLOOR_GRID_VERTICES) {
        // Preserve every prop silhouette/feather coordinate, then distribute
        // optional broad-bounce samples according to the floor aspect ratio.
        // This bounds the tensor grid for the public 100-album envelope
        // without dropping geometry-aligned contact samples.
        const aspectTargetX = Math.floor(Math.sqrt(
            MAX_BAKED_FLOOR_GRID_VERTICES * (safeWidth / safeDepth),
        ))
        targetX = Math.min(targetX, Math.max(xAxis.critical.length, aspectTargetX))
        targetZ = Math.min(targetZ, Math.max(
            zAxis.critical.length,
            Math.floor(MAX_BAKED_FLOOR_GRID_VERTICES / Math.max(1, targetX)),
        ))
        if (targetX * targetZ > MAX_BAKED_FLOOR_GRID_VERTICES) {
            targetX = Math.min(targetX, Math.max(
                xAxis.critical.length,
                Math.floor(MAX_BAKED_FLOOR_GRID_VERTICES / Math.max(1, targetZ)),
            ))
        }
    }
    // Most of those lines cross floor whose light changes evenly: a line whose
    // every point is what its neighbours would give anyway is left out.
    const needed = (lines, light, others) => {
        const kept = [0]
        for (let next = 2; next < lines.length; next += 1) {
            const from = kept.at(-1)
            let even = true
            for (let line = from + 1; line < next && even; line += 1) {
                const t = (lines[line] - lines[from]) / (lines[next] - lines[from])
                for (let other = 0; other < others.length && even; other += 1) {
                    const [first, last] = [light(from, others[other]), light(next, others[other])]
                    even = Math.abs(first + (last - first) * t - light(line, others[other])) < tolerance
                }
            }
            if (!even) kept.push(next - 1)
        }
        kept.push(lines.length - 1)
        return kept
    }
    const allXs = selectAxisValues(xAxis, targetX)
    const allZs = selectAxisValues(zAxis, targetZ)
    // The light at every crossing of all the lines, worked out once.
    const lighting = { width: safeWidth, depth: safeDepth, mode, fixtures, across: 0, along: 0 }
    const light = new Float64Array(allXs.length * allZs.length * 3)
    const poolAcross = mode === 'hall' ? null : allXs.map(across => floorPool(across, lighting))
    allZs.forEach((along, row) => {
        const rowShadows = shadows.filter(shadow => Math.abs(along - shadow.along) <= shadow.extentZ + shadow.feather)
        const pool = poolAcross ? 0 : floorPool(along, lighting)
        lighting.along = along
        allXs.forEach((across, column) => {
            lighting.across = across
            light.set(sampleFloorLighting(lighting, rowShadows, poolAcross ? poolAcross[column] : pool), (row * allXs.length + column) * 3)
        })
    })
    const redAt = (row, column) => light[(row * allXs.length + column) * 3]
    const rows = needed(allZs, redAt, allXs.map((_, column) => column))
    const columns = needed(allXs, (column, row) => redAt(row, column), rows)
    const [xs, zs] = [columns.map(column => allXs[column]), rows.map(row => allZs[row])]
    const positions = []
    const normals = []
    const uvs = []
    const colors = []
    const indices = []
    for (const row of rows) {
        const along = allZs[row]
        for (const column of columns) {
            const across = allXs[column]
            const at = (row * allXs.length + column) * 3
            positions.push(across, 0.11, along)
            normals.push(0, 1, 0)
            uvs.push((across + halfWidth) / safeWidth, (along + halfDepth) / safeDepth)
            colors.push(light[at], light[at + 1], light[at + 2])
        }
    }
    const rowLength = xs.length
    for (let zIndex = 0; zIndex < zs.length - 1; zIndex += 1) {
        for (let xIndex = 0; xIndex < xs.length - 1; xIndex += 1) {
            const a = (zIndex * rowLength) + xIndex
            const b = a + 1
            const c = a + rowLength
            const d = c + 1
            indices.push(a, c, b, b, c, d)
        }
    }

    return {
        xs,
        zs,
        positions,
        normals,
        uvs,
        colors,
        indices,
        vertexCount: xs.length * zs.length,
        indexCount: indices.length,
    }
}

export function museumHallSconcePlacements(layout = {}) {
    const bayCount = Math.max(1, Math.ceil((layout.rooms?.length || 0) / 2))
    return Array.from({ length: bayCount }, (_, index) => Number((-7 - (index * 16.5) + 7.4).toFixed(3)))
        .flatMap(z => [-1, 1].map(side => ({ side, z })))
}

export function museumPracticalSconcePlacements(placements = []) {
    // Keep one real point source in every other bay, alternating walls across
    // those selected bays. The full row of visible sconces is preserved by
    // emissive lenses and fixture-aligned baked irradiance, while this compact
    // live subset adds genuine parallax/specular response without making each
    // fragment evaluate a light for every decorative fitting in the corridor.
    return placements.filter((_, index) => {
        const bay = Math.floor(index / 2)
        if (bay % 2 !== 0) return false
        const selectedBay = Math.floor(bay / 2)
        return index % 2 === selectedBay % 2
    })
}

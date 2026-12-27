// Museum parquet: an oak herringbone field framed by plank borders and a
// walnut/maple inlay band, plus a cream-stone zone for the lobby. Everything is
// derived in the floor shader from the existing oak scan (no extra textures,
// draws or vertices) so every floor keeps sharing one program.
//
// Coordinates. Floors already carry two UV sets the shader can rely on:
// vMapUv is a world-sized grid (MUSEUM_FLOOR_TILE_METRES per unit) shared by
// the colour, normal and roughness maps, and vAoMapUv spans the floor 0..1 for
// the baked perimeter occlusion. Pattern positions come from the first, and
// distance to the walls from the second, so generated room sizes never stretch
// a plank and adjoining floors share a common plank scale.

export const MUSEUM_PARQUET = Object.freeze({
    plankWidth: 0.095, // herringbone plank width (m)
    plankRatio: 5, // herringbone plank length in widths (0.475 m)
    borderRowWidth: 0.13, // border boards run parallel to the walls
    borderBoardLength: 0.9,
    inlayWidth: 0.08, // maple fillet, walnut band, maple fillet
    fieldStart: 0.34, // distance from the visible wall line to the herringbone
    // Visible floor begins this far inside each floor mesh edge.
    inset: { hall: 0.17, room: 0.14, wing: 0.06 },
    stoneTile: 0.8,
    stoneBand: 0.24, // dark marble band inside the lobby walls
})

// Oak scan layout (wood_floor_diff_1024): nine equal boards across U, each with
// a single butt joint. The image is uploaded flipped, so a joint at pixel row y
// sits at v = 1 - y / 1024. Sampling between joints keeps each herringbone
// plank one continuous piece of oak.
export const MUSEUM_OAK_SCAN_BOARD_JOINTS = Object.freeze(
    [935, 721, 378, 938, 709, 381, 138, 988, 404].map(row => Number((1 - (row / 1024)).toFixed(4))),
)

// Pure mirror of the GLSL herringbone cell lookup (tests verify the tiling).
// p is in plank-width units; planks are ratio x 1 (horizontal) or 1 x ratio.
export function museumHerringboneCell(x, y, ratio = MUSEUM_PARQUET.plankRatio) {
    const period = 2 * ratio
    const row = Math.floor(y)
    const qx = x - row
    const qy = y - row
    const block = Math.floor(qx / period)
    const r = qx - (block * period)
    if (r < ratio) {
        return { vertical: false, along: r, across: qy, origin: [row + (block * period), row] }
    }
    const step = period - Math.floor(r)
    return {
        vertical: true,
        along: qy + step - 1,
        across: r - Math.floor(r),
        origin: [row + (block * period) + Math.floor(r), row + 1 - step],
    }
}

export const MUSEUM_PARQUET_KEYS = Object.freeze({
    detail: () => 'museum-parquet-v2-detail',
    base: () => 'museum-parquet-v2',
})

// Lamps mirrored in the polish. They hang in up to three rows running along
// the floor's length (or its width), so each pixel only looks up the nearest
// lamp of each row. A row: `at` across the floor (m, world), `y`, `size` (the
// lamp's half width, m), `gain`, and where its lamps are `along` it.
export const MUSEUM_PARQUET_LAMPS = 8
const NO_LAMP = 1e4

export function createMuseumParquetUniforms() {
    return {
        museumParquetRows: { value: Array.from({ length: 3 }, () => [0, 0, 0, 0]).flat() },
        museumParquetLamps: { value: new Array(MUSEUM_PARQUET_LAMPS * 3).fill(NO_LAMP) },
        // 1 when the rows run along world x (a room), 0 along z (the hall).
        museumParquetRowAxis: { value: 0 },
        // x/y: floor size (m), z: hidden inset under walls (m),
        // w: field start (m from the visible edge); <= 0 lays border boards only.
        museumParquetFrame: { value: [1, 1, 0, MUSEUM_PARQUET.fieldStart] },
        // x: lobby stone enabled, y/z: stone span along the floor's long axis (m),
        // w: herringbone axis (0 = zigzag along V, 1 = along U).
        museumParquetZone: { value: [0, 0, 0, 0] },
    }
}

export function setMuseumParquetUniforms(uniforms, {
    width = 1,
    depth = 1,
    inset = MUSEUM_PARQUET.inset.wing,
    fieldStart = MUSEUM_PARQUET.fieldStart,
    stone = null,
    lamps = null,
} = {}) {
    const frame = uniforms.museumParquetFrame.value
    frame[0] = Math.max(0.001, Math.abs(Number(width) || 1))
    frame[1] = Math.max(0.001, Math.abs(Number(depth) || 1))
    frame[2] = Math.max(0, Number(inset) || 0)
    frame[3] = Number(fieldStart) || 0
    const zone = uniforms.museumParquetZone.value
    zone[0] = stone ? 1 : 0
    zone[1] = stone ? stone[0] : 0
    zone[2] = stone ? stone[1] : 0
    // Run the zigzag down the longer side of the room.
    zone[3] = frame[0] > frame[1] * 1.08 ? 1 : 0
    const rows = uniforms.museumParquetRows?.value
    if (rows) {
        rows.fill(0)
        uniforms.museumParquetLamps.value.fill(NO_LAMP)
        uniforms.museumParquetRowAxis.value = lamps?.axis === 'x' ? 1 : 0
        for (const [row, { at, y, size, gain, along }] of (lamps?.rows ?? []).slice(0, 3).entries()) {
            rows.splice(row * 4, 4, at, y, size, along.length ? gain : 0)
            along.slice(0, MUSEUM_PARQUET_LAMPS).forEach((place, index) => { uniforms.museumParquetLamps.value[row * MUSEUM_PARQUET_LAMPS + index] = place })
        }
    }
    return uniforms
}

const BOARD_JOINTS_GLSL = MUSEUM_OAK_SCAN_BOARD_JOINTS.map(value => value.toFixed(4)).join(', ')

const PARQUET_COMMON = /* glsl */`
uniform vec4 museumParquetFrame;
uniform vec4 museumParquetZone;
uniform vec4 museumParquetRows[3];
uniform float museumParquetLamps[${MUSEUM_PARQUET_LAMPS * 3}];
uniform float museumParquetRowAxis;
uniform float museumParquetLampGain;
const float PQ_TILE = 1.7;
const float PQ_W = ${MUSEUM_PARQUET.plankWidth.toFixed(4)};
const float PQ_N = ${MUSEUM_PARQUET.plankRatio.toFixed(1)};
const float PQ_ROW = ${MUSEUM_PARQUET.borderRowWidth.toFixed(4)};
const float PQ_BOARD = ${MUSEUM_PARQUET.borderBoardLength.toFixed(4)};
const float PQ_INLAY = ${MUSEUM_PARQUET.inlayWidth.toFixed(4)};
const float PQ_STONE = ${MUSEUM_PARQUET.stoneTile.toFixed(4)};
const float PQ_STONE_BAND = ${MUSEUM_PARQUET.stoneBand.toFixed(4)};
const float pqJoint[9] = float[9](${BOARD_JOINTS_GLSL});
// Box-filtered step: coverage of [edge, inf) over a footprint of width w.
float pqStepBox(float d, float edge, float w) {
    return clamp((d - edge) / w + 0.5, 0.0, 1.0);
}
float pqHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
#ifdef MUSEUM_SURFACE_DETAIL
float pqNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(pqHash(i), pqHash(i + vec2(1.0, 0.0)), f.x),
        mix(pqHash(i + vec2(0.0, 1.0)), pqHash(i + vec2(1.0)), f.x), f.y);
}
#endif
`

// Resolves the plank under this fragment: texture coordinate and explicit
// gradients (continuous across plank joints, so mip selection never flashes
// along the seams), grain axes for the normal map, tint and seam distance.
const PARQUET_RESOLVE = /* glsl */`
    vec2 pqP = vMapUv * PQ_TILE;
    vec2 pqDPdx = dFdx(pqP);
    vec2 pqDPdy = dFdy(pqP);
    float pqMpp = max(max(length(pqDPdx), length(pqDPdy)), 1e-5);
    vec2 pqE = vAoMapUv;
    vec2 pqEdge = min(pqE, 1.0 - pqE) * museumParquetFrame.xy - museumParquetFrame.z;
    if (museumParquetZone.x > 0.5) {
        // The stone zone's boundary frames the oak like a wall would.
        pqEdge.y = min(pqEdge.y, min(abs(pqP.y - museumParquetZone.y), abs(pqP.y - museumParquetZone.z)));
    }
    float pqEdgeDist = min(pqEdge.x, pqEdge.y);
    bool pqNearU = pqEdge.x < pqEdge.y;
    float pqFieldStart = museumParquetFrame.w;
    vec2 pqAlongDir = vec2(0.0, 1.0);
    vec2 pqAcrossDir = vec2(1.0, 0.0);
    float pqAlong = 0.0;
    float pqAcross = 0.0;
    float pqAcrossWidth = PQ_ROW;
    float pqLength = PQ_BOARD;
    float pqSeam = 1.0;
    // Inlay fillets and stone cabochons are box-filtered over the pixel
    // footprint, so thin bands never break up into dashes at grazing angles.
    float pqLight = 0.0;
    float pqDark = 0.0;
    float pqGrain = 0.0;
    vec2 pqId = vec2(0.0);
    bool pqStone = museumParquetZone.x > 0.5 && pqP.y > museumParquetZone.y && pqP.y < museumParquetZone.z;
    if (pqStone) {
        pqAcrossWidth = PQ_STONE;
        pqLength = PQ_STONE;
        if (pqEdgeDist < PQ_STONE_BAND) {
            // Dark marble band along the walls and across the oak threshold.
            float piece = (pqNearU ? pqP.y : pqP.x) / 0.6;
            pqId = vec2(floor(piece), pqNearU ? 211.0 : 212.0);
            pqSeam = min(abs(PQ_STONE_BAND - pqEdgeDist), min(fract(piece), 1.0 - fract(piece)) * 0.6);
            pqSeam = min(pqSeam, abs(pqEdge.x - pqEdge.y) * 0.70710678);
            pqAlong = fract(piece) * 0.6;
            pqAcross = clamp(pqEdgeDist / PQ_STONE_BAND, 0.0, 1.0);
        } else {
            // Square cream tiles with a dark cabochon at every corner.
            vec2 tile = pqP / PQ_STONE;
            vec2 local = fract(tile);
            pqId = floor(tile) + vec2(311.0, 97.0);
            vec2 toJoint = min(local, 1.0 - local) * PQ_STONE;
            float corner = abs(local.x - 0.5) + abs(local.y - 0.5);
            // Distance (m) outside the corner diamond, which reaches 0.1 m along each joint.
            float cabochon = (1.0 - corner) * PQ_STONE * 0.70710678 - 0.071;
            pqDark = 1.0 - pqStepBox(cabochon, 0.0, pqMpp);
            // The cabochon is one piece; the tile joints stop at its edges.
            pqSeam = cabochon < 0.0 ? -cabochon : min(min(toJoint.x, toJoint.y), cabochon);
            pqAlong = local.y * PQ_STONE;
            pqAcross = local.x;
        }
        pqDark = max(pqDark, 1.0 - pqStepBox(pqEdgeDist, PQ_STONE_BAND, pqMpp));
    } else if (pqFieldStart > 0.0 && pqEdgeDist >= pqFieldStart) {
        bool swapAxis = museumParquetZone.w > 0.5;
        vec2 fieldP = swapAxis ? pqP.yx : pqP;
        // 45 degrees: the zigzag runs along the floor's long axis.
        vec2 p = vec2(fieldP.x + fieldP.y, fieldP.y - fieldP.x) * (0.70710678 / PQ_W);
        float row = floor(p.y);
        float qx = p.x - row;
        float qy = p.y - row;
        float period = 2.0 * PQ_N;
        float block = floor(qx / period);
        float r = qx - block * period;
        vec2 hAlong = vec2(0.70710678, 0.70710678);
        vec2 vAlong = vec2(-0.70710678, 0.70710678);
        if (r < PQ_N) {
            pqAlong = r * PQ_W;
            pqAcross = qy;
            pqId = vec2(row + block * period, row);
            pqAlongDir = hAlong;
            pqAcrossDir = vAlong;
            pqGrain = 1.0;
        } else {
            float stair = period - floor(r);
            pqAlong = (qy + stair - 1.0) * PQ_W;
            pqAcross = fract(r);
            pqId = vec2(row + block * period + floor(r), row + 1.0 - stair) + vec2(0.5, 0.25);
            pqAlongDir = vAlong;
            pqAcrossDir = hAlong;
            pqGrain = -1.0;
        }
        if (swapAxis) {
            pqAlongDir = pqAlongDir.yx;
            pqAcrossDir = pqAcrossDir.yx;
        }
        pqAcrossWidth = PQ_W;
        pqLength = PQ_W * PQ_N;
        pqSeam = min(min(pqAcross, 1.0 - pqAcross) * PQ_W, min(pqAlong, pqLength - pqAlong));
    } else {
        // Border boards (and the inlay just inside them) follow the nearest
        // wall; the two directions meet on a mitred diagonal at the corners.
        float wallDist = max(pqNearU ? pqEdge.x : pqEdge.y, 0.0);
        float run = pqNearU ? pqP.y : pqP.x;
        float side = (pqNearU ? step(0.5, pqE.x) : 2.0 + step(0.5, pqE.y));
        if (!pqNearU) {
            pqAlongDir = vec2(1.0, 0.0);
            pqAcrossDir = vec2(0.0, 1.0);
        }
        float bandStart = pqFieldStart - PQ_INLAY;
        if (pqFieldStart > 0.0 && wallDist >= bandStart) {
            float t = wallDist - bandStart;
            pqAcross = t / PQ_INLAY;
            pqAcrossWidth = PQ_INLAY;
            pqLength = 1.2;
            float boardRun = run + 0.37 * side;
            pqAlong = fract(boardRun / pqLength) * pqLength;
            pqId = vec2(floor(boardRun / pqLength), 60.0 + side);
            pqSeam = min(min(abs(t - 0.015), abs(t - (PQ_INLAY - 0.015))), min(pqAlong, pqLength - pqAlong));
            pqSeam = min(pqSeam, min(t, PQ_INLAY - t));
        } else {
            float rowIndex = floor(wallDist / PQ_ROW);
            pqAcross = fract(wallDist / PQ_ROW);
            float boardRun = run + pqHash(vec2(rowIndex, side)) * PQ_BOARD;
            pqAlong = fract(boardRun / PQ_BOARD) * PQ_BOARD;
            pqId = vec2(floor(boardRun / PQ_BOARD), rowIndex * 4.0 + side + 17.0);
            pqSeam = min(min(pqAcross, 1.0 - pqAcross) * PQ_ROW, min(pqAlong, PQ_BOARD - pqAlong));
        }
        pqSeam = min(pqSeam, abs(pqEdge.x - pqEdge.y) * 0.70710678);
    }
    if (!pqStone && pqFieldStart > 0.0) {
        float s0 = pqStepBox(pqEdgeDist, pqFieldStart - PQ_INLAY, pqMpp);
        float s1 = pqStepBox(pqEdgeDist, pqFieldStart - PQ_INLAY + 0.015, pqMpp);
        float s2 = pqStepBox(pqEdgeDist, pqFieldStart - 0.015, pqMpp);
        float s3 = pqStepBox(pqEdgeDist, pqFieldStart, pqMpp);
        pqLight = (s0 - s1) + (s2 - s3);
        pqDark = s1 - s2;
    }
    float pqH1 = pqHash(pqId);
    float pqH2 = pqHash(pqId + 19.19);
    float pqH3 = pqHash(pqId + 41.7);
    // Per-plank character fades out before a plank spans a few pixels so the
    // field settles to an even oak tone instead of shimmering at distance.
    float pqVary = 1.0 - smoothstep(0.022, 0.065, pqMpp);
    float pqFlip = pqH2 > 0.5 ? -1.0 : 1.0;
    float pqBoard = min(floor(pqH1 * 9.0), 8.0);
    float pqSpan = pqLength / PQ_TILE;
    float pqStart = pqJoint[int(pqBoard)] + 0.02 + pqH3 * max(0.0, 0.96 - pqSpan);
    float pqU = pqFlip > 0.0 ? pqAcross : 1.0 - pqAcross;
    vec2 pqUv = vec2((pqBoard + 0.12 + 0.76 * pqU) / 9.0, pqStart + pqAlong / PQ_TILE);
    vec2 pqScale = vec2(0.76 / (9.0 * pqAcrossWidth), 1.0 / PQ_TILE);
    vec2 pqUvDx = vec2(dot(pqAcrossDir, pqDPdx), dot(pqAlongDir, pqDPdx)) * pqScale;
    vec2 pqUvDy = vec2(dot(pqAcrossDir, pqDPdy), dot(pqAlongDir, pqDPdy)) * pqScale;
    if (pqStone) {
        // Stone borrows the oak scan only as faint, heavily stretched
        // micro-texture (and its normal/roughness response, softened).
        pqUv = vec2(pqH1 * 7.0 + pqAcross * 0.08, pqH3 + pqAlong / (PQ_TILE * 5.0));
        pqUvDx = vec2(dot(vec2(1.0, 0.0), pqDPdx) * 0.08 / PQ_STONE, dot(vec2(0.0, 1.0), pqDPdx) / (PQ_TILE * 5.0));
        pqUvDy = vec2(dot(vec2(1.0, 0.0), pqDPdy) * 0.08 / PQ_STONE, dot(vec2(0.0, 1.0), pqDPdy) / (PQ_TILE * 5.0));
    }
    float pqSeamCoverage = clamp(0.0038 / pqMpp, 0.0, 1.0);
    float pqSeamLine = (1.0 - smoothstep(0.0009, 0.0009 + pqMpp, pqSeam)) * pqSeamCoverage;
    float pqContact = mix(0.8, 1.0, smoothstep(0.0, 0.3, pqEdgeDist));
#ifdef MUSEUM_SURFACE_DETAIL
    // Long-wavelength polish: buffed lanes and duller patches in the finish.
    float pqPolish = pqNoise(pqP * 0.42) * 0.65 + pqNoise(pqP * 1.7 + 7.3) * 0.35;
#else
    float pqPolish = 0.5;
#endif
`

const PARQUET_MAP = /* glsl */`
    vec4 sampledDiffuseColor = textureGrad(map, pqUv, pqUvDx, pqUvDy);
    if (pqStone) {
        // Polished limestone: soft clouding and fine wavy veins (an fbm
        // isoline, offset per tile as each slab is cut separately). The oak
        // scan only contributes faint micro-texture.
        float grain = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float tileTone = mix(0.93, 1.07, pqH2 * pqVary + 0.5 * (1.0 - pqVary));
#ifdef MUSEUM_SURFACE_DETAIL
        vec2 sp = pqP * 1.25 + pqH1 * 31.0;
        float fbm = pqNoise(sp) * 0.55 + pqNoise(sp * 2.3 + 5.1) * 0.3 + pqNoise(sp * 5.3 + 1.7) * 0.15;
        float veinBlur = 0.012 + pqMpp * 3.0;
        float vein = (1.0 - smoothstep(0.0, veinBlur, abs(fbm - 0.5))) * clamp(0.03 / veinBlur, 0.0, 1.0);
        float cloud = pqNoise(sp * 0.45 + 9.0);
#else
        float vein = 0.0;
        float cloud = 0.5;
#endif
        vec3 cream = vec3(0.46, 0.41, 0.335) * (0.9 + 0.2 * cloud) * tileTone * (1.0 - 0.2 * vein);
        vec3 dark = vec3(0.085, 0.064, 0.056) * (0.85 + 0.3 * cloud) * tileTone + vein * vec3(0.07, 0.06, 0.052);
        sampledDiffuseColor.rgb = mix(cream, dark, pqDark) * (0.96 + 0.2 * clamp(grain - 0.2, -0.2, 0.2));
        // Stone keeps its own colour; the oak tint would muddy it.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.85);
    } else {
        // Herringbone rows catch the light differently with grain direction.
        float shade = (1.0 + (pqH3 - 0.5) * 0.26 * pqVary) * (1.0 + pqGrain * 0.06);
        // Maple fillets and a walnut band, cut from the same oak response.
        vec3 oak = sampledDiffuseColor.rgb;
        vec3 maple = pow(oak, vec3(0.62)) * 1.12;
        vec3 walnut = pow(oak, vec3(1.45)) * 0.72;
        sampledDiffuseColor.rgb = (oak * (1.0 - pqLight - pqDark) + maple * pqLight + walnut * pqDark) * shade;
    }
    sampledDiffuseColor.rgb *= (1.0 - 0.6 * pqSeamLine) * pqContact;
    diffuseColor *= sampledDiffuseColor;
`

const PARQUET_ROUGHNESS = /* glsl */`
    float roughnessFactor = roughness;
    #ifdef USE_ROUGHNESSMAP
        vec4 texelRoughness = textureGrad(roughnessMap, pqUv, pqUvDx, pqUvDy);
        roughnessFactor *= pqStone ? mix(0.42, 0.62, texelRoughness.g) : texelRoughness.g;
    #endif
    roughnessFactor *= mix(0.84, 1.14, pqPolish) * (1.0 + (pqH2 - 0.5) * 0.16 * pqVary) * (1.0 + 0.35 * pqSeamLine);
`

const PARQUET_NORMAL = /* glsl */`
    #ifdef USE_NORMALMAP_TANGENTSPACE
        vec3 mapN = textureGrad(normalMap, pqUv, pqUvDx, pqUvDy).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale * (pqStone ? 0.25 : 1.0);
        // The scan's U axis crosses each plank, V follows its grain; turn both
        // into the floor UV frame the tangent basis was built from.
        mapN.xy = pqAcrossDir * (mapN.x * pqFlip) + pqAlongDir * mapN.y;
        normal = normalize(tbn * mapN);
    #endif
`

const PARQUET_CLEARCOAT = /* glsl */`
    #include <lights_physical_fragment>
    #ifdef USE_CLEARCOAT
        material.clearcoat *= (pqStone ? 0.5 : mix(0.5, 1.1, pqPolish)) * (1.0 - 0.6 * pqSeamLine);
        material.clearcoatRoughness = clamp(material.clearcoatRoughness * (pqStone ? 1.6 : mix(1.9, 1.4, pqPolish)), 0.0525, 1.0);
    #endif
`

// Each row's nearest lamp, mirrored: the highlight of a polished but slightly
// uneven surface, so it draws out toward the viewer and breaks from board to
// board where they lie a hair off level.
const PARQUET_REFLECTIONS = /* glsl */`
    {
        vec3 eyeDir = normalize(inverseTransformDirection(normalize(vViewPosition), viewMatrix));
        vec3 at = cameraPosition - inverseTransformDirection(normalize(vViewPosition), viewMatrix) * length(vViewPosition);
        vec2 lie = (vec2(pqH1, pqH2) - 0.5) * (pqStone ? 0.006 : 0.03) * pqVary;
        vec3 glow = vec3(0.0);
        for (int row = 0; row < 3; row += 1) {
            vec4 lamps = museumParquetRows[row];
            if (lamps.w <= 0.0) continue;
            bool alongX = museumParquetRowAxis > 0.5;
            float here = alongX ? at.x : at.z;
            // Where the mirrored line of sight reaches the row's height.
            float mirrored = here - (alongX ? eyeDir.x : eyeDir.z) * (lamps.y - at.y) / max(0.02, eyeDir.y);
            // The two lamps either side of it: one alone would cut off where the
            // next takes over. The further fades out before a third does.
            vec3 best = vec3(1e5);
            vec2 place = vec2(0.0);
            for (int lamp = 0; lamp < ${MUSEUM_PARQUET_LAMPS}; lamp += 1) {
                float candidate = museumParquetLamps[row * ${MUSEUM_PARQUET_LAMPS} + lamp];
                float off = abs(candidate - mirrored);
                if (off < best.x) { best = vec3(off, best.xy); place = vec2(candidate, place.x); }
                else if (off < best.y) { best = vec3(best.x, off, best.y); place.y = candidate; }
                else if (off < best.z) best.z = off;
            }
            for (int side = 0; side < 2; side += 1) {
                if (best[side] > 60.0) continue;
                vec3 to = (alongX ? vec3(place[side], lamps.y, lamps.x) : vec3(lamps.x, lamps.y, place[side])) - at;
                float away = length(to);
                vec3 middle = normalize(to / away + eyeDir);
                float spread = (pqStone ? 0.05 : mix(0.105, 0.07, pqPolish)) + 0.35 * lamps.z / away;
                vec2 slope = middle.xz / max(0.05, middle.y) + lie;
                float mirror = exp(-dot(slope, slope) / (spread * spread));
                float grazing = 1.0 - max(0.0, dot(eyeDir, middle));
                float sheen = 0.16 + 0.84 * grazing * grazing * grazing;
                float share = smoothstep(0.0, 0.7, (best.z - best[side]) / max(0.001, best.z - best.x));
                glow += share * mirror * sheen * lamps.w * 20.0 / (6.0 + away * away * 0.3) * vec3(1.0, 0.72, 0.42);
            }
        }
        outgoingLight += glow * museumParquetLampGain * (1.0 - 0.75 * pqSeamLine) * (0.55 + 0.6 * pqPolish) * mix(0.75, 1.0, smoothstep(0.0, 0.25, pqEdgeDist));
    }
    #include <opaque_fragment>
`

// For the surface that is all of the gallery's in one (museumOneSurface).
export const MUSEUM_PARQUET_GLSL = Object.freeze({ common: PARQUET_COMMON, resolve: PARQUET_RESOLVE, map: PARQUET_MAP, roughness: PARQUET_ROUGHNESS, normal: PARQUET_NORMAL, clearcoat: PARQUET_CLEARCOAT, reflections: PARQUET_REFLECTIONS })

// Patches a MeshPhysicalMaterial floor that already uses map + normalMap +
// roughnessMap + aoMap. Call from onBeforeCompile with the material's own
// uniform object and pair it with MUSEUM_PARQUET_KEYS so all floors share one
// program per device class.
// `lampGain`: a shared uniform for how bright the lamps burn just now.
export function applyMuseumParquetFloor(shader, uniforms, { detail = true, lampGain = { value: 1 } } = {}) {
    Object.assign(shader.uniforms, uniforms, { museumParquetLampGain: lampGain })
    shader.fragmentShader = `${detail ? '#define MUSEUM_SURFACE_DETAIL\n' : ''}${shader.fragmentShader}`
        .replace('#include <common>', `#include <common>\n${PARQUET_COMMON}`)
        .replace('#include <map_fragment>', `${PARQUET_RESOLVE}\n#ifdef USE_MAP\n${PARQUET_MAP}\n#endif`)
        .replace('#include <roughnessmap_fragment>', PARQUET_ROUGHNESS)
        .replace('#include <normal_fragment_maps>', PARQUET_NORMAL)
        .replace('#include <lights_physical_fragment>', PARQUET_CLEARCOAT)
        .replace('#include <opaque_fragment>', PARQUET_REFLECTIONS)
}

import { ALBUM_HANG_HEIGHT } from './museumAlbumWing'
import { MUSEUM_DIMENSIONS } from './museumLayout'

// Step into a single photograph: each print in an album wing opens onto its
// own themed viewing room. The theme is picked by hashing the photo, so every
// visitor who steps into the same print lands in the same place (and the same
// multiplayer space), while neighbouring prints get different rooms.
//
// A room is laid out like a one-bay album wing (`bays`, `obstacles`, `spawn`,
// `portals`), so walking, collision, emotes and visitors all work unchanged.
// Coordinates: the entrance is at z = 0, the photo's screen at the far end
// (negative z), x = 0 down the middle. Obstacles are boxes the walking body
// keeps clear of ({ position, size: [width, height, depth], rotationY }).

const box = (x, z, width, depth, rotationY = 0, height = 1.2) => ({ position: [x, height / 2, z], size: [width, height, depth], rotationY })
// Ground the body keeps out of that casts no contact shadow (lava, water).
const zone = (...args) => ({ ...box(...args), shade: false })
// A tree trunk, shaded by its whole canopy.
const tree = (x, z) => ({ ...box(x, z, 1.1, 1.1), shadow: { shape: 'ellipse', scale: 3.2, strength: 0.34 } })

export const MUSEUM_PHOTO_THEMES = Object.freeze([
    {
        id: 'lair',
        name: 'The Island Lair',
        blurb: 'A volcano command deck with a wall of monitors',
        width: 22, length: 26, height: 9,
        // The photo fills the central monitor of a curved video wall.
        screen: { position: [0, 4.4, -23.6], width: 11.5, height: 6.4 },
        obstacles: [
            // Curved command console (three segments) and the big chair.
            box(0, -14.2, 6.2, 1.5), box(-4.35, -13.35, 3, 1.4, -0.55), box(4.35, -13.35, 3, 1.4, 0.55),
            box(-5.08, -12.16, 1.4, 1.4),
            // Basalt columns.
            ...[-1, 1].flatMap(side => [box(side * 8.6, -7.5, 1.8, 1.8), box(side * 8.6, -17.5, 1.8, 1.8)]),
            // Server racks (and a barrel) by the entrance, barrel stacks by the monitor wall.
            ...[-1, 1].flatMap(side => [box(side * 7.35, -3.75, 1.0, 4.7), box(side * 6.55, -20.2, 2.0, 2.0)]),
            // A torpedo on its trolley and a stack of equipment cases, either side of the walkway.
            box(-5.4, -6.8, 1.3, 3.3), box(5.5, -7.0, 1.7, 2.7),
            // The work light behind the console.
            box(-3.2, -16.8, 0.9, 0.9),
            // Cabinets under the monitor wall.
            box(0, -24.05, 12.4, 1.0), ...[-1, 1].map(side => box(side * 7.0, -23.5, 3.3, 1.0, -side * 0.32)),
            // Lava channels along both side walls.
            ...[-1, 1].map(side => zone(side * 9.9, -13.2, 2.2, 26.4)),
        ],
        sky: { top: '#140604', bottom: '#2a0d06' },
        // Lava's glow along both rails (long enough that its ends fall outside
        // the room) and the console's; the lamps and the lava light the rest.
        pools: [[-8.6, -13, 40, 3.6, '#ff5a1f', 0.2, 'ellipse', -Math.PI / 2, true], [8.6, -13, 40, 3.6, '#ff5a1f', 0.2, 'ellipse', Math.PI / 2, true],
            [0, -12.6, 12, 5, '#5fd8ff', 0.06, 'ellipse', 0, true]],
        fog: { color: '#1b0b07', near: 16, far: 58 },
        light: { ambient: '#4a2a20', ambientIntensity: 0.42, sky: '#ff7448', ground: '#2a1008', hemiIntensity: 0.78,
            sun: '#ff9a6a', sunIntensity: 0.35, sunPosition: [6, 12, -4] },
        // The hanging lamps mid-room first, then the lava under each rail.
        points: [
            { position: [-6, 6.6, -9.5], color: '#ffc890', intensity: 45, distance: 16 },
            { position: [6, 6.6, -9.5], color: '#ffc890', intensity: 45, distance: 16 },
            { position: [-9.7, 1.0, -11.4], color: '#ff6a2a', intensity: 28, distance: 11 },
            { position: [9.7, 1.0, -11.4], color: '#ff6a2a', intensity: 28, distance: 11 },
        ],
        spots: [
            { color: '#ff5a2a', intensity: 90, position: [0, 8.6, -17], target: [0, 0, -14], angle: 0.8, distance: 18 },
            { color: '#6fd2ff', intensity: 60, position: [0, 8.4, -20], target: [0, 4, -23.6], angle: 0.75, distance: 14 },
        ],
    },
    {
        id: 'drive-in',
        name: 'Starlight Drive-In',
        blurb: 'A summer-night drive-in theatre',
        width: 40, length: 46, height: 40,
        screen: { position: [0, 7.4, -42.4], width: 17, height: 9.6 },
        obstacles: [
            // Two rows of parked cars angled toward the screen.
            ...[-10.5, -3.5, 3.5, 10.5].map((x, index) => box(x, -24, 2.1, 4.6, (index - 1.5) * -0.06)),
            ...[-7, 0, 7].map((x, index) => box(x, -16, 2.1, 4.6, (index - 1) * -0.05)),
            // Speaker posts beside each car.
            ...[-12.6, -5.6, 1.4, 8.4].map(x => box(x, -24.2, 0.3, 0.3)),
            ...[-9.1, -2.1, 4.9].map(x => box(x, -16.2, 0.3, 0.3)),
            // Projection booth and concession stand (turned side-on to the lot).
            box(-7, -6.5, 4.4, 3.2), box(14.3, -9, 5, 7),
            // Screen tower legs.
            ...[-7.5, 7.5].map(x => box(x, -42.4, 1.2, 1.4)),
            // Lamp posts, picnic tables, bins, string-light poles, ticket booth and marquee.
            ...[[-15.6, -12.5], [-15.6, -29], [15.6, -15.8], [15.6, -30], [-12.2, -38.6], [12.2, -38.6]].map(([x, z]) => box(x, z, 0.5, 0.5, 0, 6)),
            ...[-7, -10.6].map(z => box(9, z, 2, 1.7)),
            ...[[11.6, -4.6], [11.6, -13.2], [6.4, -5], [6.4, -12.8], [-12.6, -4.4]].map(([x, z]) => box(x, z, 0.6, 0.6)),
            box(-15.8, -2.6, 2, 2, 0, 2.6), box(17.4, -21.6, 4.1, 0.7, -0.74, 3),
            // A third row nearest the entrance (tagged so the theme finds them),
            // with camp chairs and coolers beside them.
            ...[[-11, -10.5, 0.04], [-4.4, -11, 0.02], [4.4, -11, -0.03]].map(([x, z, angle]) => ({ ...box(x, z, 2.1, 4.6, angle), car: true })),
            ...[[-8.5, -11.3], [-6.9, -11.3], [6.1, -10.9]].map(([x, z]) => box(x, z, 0.6, 0.6, 0, 0.9)),
            ...[[-7.7, -9.9], [6.0, -9.3]].map(([x, z]) => box(x, z, 0.7, 0.5, 0, 0.45)),
        ],
        sky: { top: '#03050f', bottom: '#162038', stars: 1, moon: [-0.35, 0.42, -0.84] },
        // Real lights carry the near lamps, booth lamp, marquee and stand; a
        // few broad, faint pools stand in for the far lamps and tail lights.
        pools: [...[-10.5, -3.5, 3.5, 10.5].map(x => [x, -20.6, 4.4, 3.4, '#ff2a1a', 0.06]),
            ...[-7, 0, 7].map(x => [x, -12.6, 4.4, 3.4, '#ff2a1a', 0.06]),
            ...[[-14.4, -29], [14.4, -30], [-11, -38.6], [11, -38.6]].map(([x, z]) => [x, z, 13, 13, '#ffc88a', 0.15]),
            [-13.6, -2.6, 8, 8, '#ffc27a', 0.14]],
        points: [
            { position: [-14.4, 5.6, -12.5], color: '#ffc88a', intensity: 75, distance: 17 },
            { position: [14.4, 5.6, -15.8], color: '#ffc88a', intensity: 75, distance: 17 },
            { position: [-3.7, 2.9, -6.6], color: '#ffd29e', intensity: 16, distance: 10 },
            { position: [15.6, 6.2, -20.2], color: '#ff7ab0', intensity: 45, distance: 15 },
        ],
        spill: 0.28,
        fog: { color: '#0b1020', near: 26, far: 150 },
        light: { ambient: '#2a3758', ambientIntensity: 0.32, sky: '#5a6fa8', ground: '#1a1812', hemiIntensity: 0.5,
            sun: '#a8bfff', sunIntensity: 0.6, sunPosition: [-14, 22, -30] },
        spots: [
            { color: '#fff1d0', intensity: 160, position: [-6.4, 4.2, -8.2], target: [0, 7.4, -42.4], angle: 0.32, distance: 46 },
            { color: '#ffb36b', intensity: 60, position: [12.2, 4.6, -9], target: [8.5, 0, -9], angle: 0.95, distance: 13 },
        ],
    },
    {
        id: 'starship',
        name: 'Observation Deck',
        blurb: 'The bridge of a starship, far from home',
        width: 16, length: 21, height: 7,
        screen: { position: [0, 3.7, -17.4], width: 8.4, height: 4.8 },
        obstacles: [
            // The hexagonal holotable, as three overlapping boxes.
            ...[0, Math.PI / 3, -Math.PI / 3].map(rotation => box(0, -9.4, 3.12, 1.8, rotation)),
            // Crew stations against the walls, with their chairs.
            ...[-1, 1].flatMap(side => [-6.5, -13.2].flatMap(z => [box(side * 6.65, z, 1.95, 4.4), box(side * 4.9, z, 0.9, 2.9)])),
            // Cargo crates stacked by the entrance.
            ...[-1, 1].map(side => box(side * 6.55, -2.2, 2.3, 2.6)),
            box(0, -17.1, 10.4, 1.3),
            // The hull's lower walls and the great window's sill, so a visitor stops
            // at their surface instead of leaning through the glass.
            ...[-1, 1].map(side => box(side * 7.8, -10.3, 0.4, 20.6)),
            box(0, -20.55, 16, 0.9),
            // The bench before the lockers, the planter by the door and the tool chest.
            box(3.48, -0.6, 1.7, 0.45, 0, 0.5), box(-5.0, -0.5, 0.7, 0.7, 0, 1.0), box(6.95, -9.4, 0.55, 0.75, 0, 1.0),
        ],
        sky: { top: '#02030a', bottom: '#060818', stars: 1, nebula: 1 },
        // Just the holotable's broad glow on the deck; the ceiling panels and the
        // stations' screens are real lights.
        pools: [[0, -9.4, 8, 8, '#3fd8ff', 0.1, 'ellipse', 0, true]],
        fog: { color: '#05070f', near: 40, far: 160 },
        light: { ambient: '#2a3a60', ambientIntensity: 0.3, sky: '#7fb6ff', ground: '#0a0c18', hemiIntensity: 0.5,
            sun: '#cfe3ff', sunIntensity: 0.4, sunPosition: [8, 6, -30] },
        // The ceiling's light panels first, then the crew stations' screens.
        points: [
            { position: [0, 6.1, -5.6], color: '#d8e8ff', intensity: 32, distance: 14 },
            { position: [0, 6.1, -13.0], color: '#d8e8ff', intensity: 32, distance: 14 },
            { position: [-5.4, 2.4, -9.85], color: '#4fc8ff', intensity: 10, distance: 8 },
            { position: [5.4, 2.4, -9.85], color: '#4fc8ff', intensity: 10, distance: 8 },
        ],
        spots: [
            { color: '#4fd6ff', intensity: 55, position: [0, 6.6, -9.4], target: [0, 1, -9.4], angle: 0.7, distance: 10 },
            { color: '#9a7bff', intensity: 45, position: [0, 6.6, -3], target: [0, 0, -6], angle: 0.9, distance: 10 },
        ],
    },
    {
        id: 'forest',
        name: 'Firefly Glade',
        blurb: 'A clearing in an old forest at golden hour',
        width: 34, length: 38, height: 30,
        screen: { position: [0, 3.1, -31.2], width: 7.4, height: 4.9 },
        obstacles: [
            ...[[-6.5, -8], [7.2, -10.5], [-10.5, -18], [10, -21], [-7.4, -27.5], [8.2, -29], [-13.5, -6], [13.5, -15],
                [-14, -30], [14.5, -33], [-3.8, -35.5], [4.6, -35.8]].map(([x, z]) => tree(x, z)),
            // Boulders, the easel's legs and the stream along the left.
            box(5.2, -16, 1.8, 1.4, 0.5), box(-4.6, -22.5, 1.5, 1.2, -0.3),
            box(0, -31.6, 9, 0.7),
            zone(-15.2, -19, 2.6, 38),
            // Two fallen logs, a cut stump and a mossy boulder by the entrance.
            box(-8.8, -13.5, 5.2, 0.9, 0.35, 0.8), box(11, -25.5, 4.4, 0.8, -0.5, 0.7), box(-11.6, -23.2, 1, 1),
            box(-11.6, -3, 2.2, 1.7, 0.3),
            // A bench beside the path and a signpost by the entrance.
            box(2.75, -8.2, 0.7, 1.9), box(-2.6, -5.4, 0.4, 0.4),
        ],
        sky: { top: '#5b86c4', bottom: '#f2b878', sun: [0.55, 0.16, -0.82] },
        // One broad, soft warm wash over the clearing and one before the
        // shrine; the real lights below do the rest.
        pools: [[0, -15, 20, 26, '#ffcf88', 0.07], [0, -29.4, 11, 5, '#ffd9a0', 0.07]],
        // Sun pouring into the clearing over the path, the shrine's glow and
        // its two lanterns (phones light the first two).
        points: [
            { position: [0.5, 7.5, -12], color: '#ffc477', intensity: 45, distance: 16 },
            { position: [0, 4.6, -28.4], color: '#ffd9a0', intensity: 26, distance: 10 },
            { position: [-4.75, 5.55, -30.9], color: '#ffb860', intensity: 12, distance: 7 },
            { position: [4.75, 5.55, -30.9], color: '#ffb860', intensity: 12, distance: 7 },
        ],
        spill: 0.1,
        fog: { color: '#c79f74', near: 14, far: 70 },
        light: { ambient: '#6f5a3c', ambientIntensity: 0.32, sky: '#ffd9a0', ground: '#2b3518', hemiIntensity: 0.62,
            sun: '#ffc27a', sunIntensity: 1.25, sunPosition: [18, 9, -26] },
        spots: [
            { color: '#ffd9a8', intensity: 70, position: [0, 7, -26], target: [0, 3, -31.2], angle: 0.6, distance: 14 },
            { color: '#ffb067', intensity: 0, position: [0, 6, -10], target: [0, 0, -10], angle: 0.6, distance: 8 },
        ],
    },
    {
        id: 'zen',
        name: 'Moon Garden',
        blurb: 'A raked-sand garden with a lantern-lit pavilion',
        width: 24, length: 28, height: 20,
        screen: { position: [0, 2.9, -22.8], width: 6.2, height: 4.1 },
        obstacles: [
            // Koi pond, blossom tree, stone lanterns, rocks and the pavilion.
            zone(-6.5, -11.5, 6.2, 5), { ...box(7, -9.5, 1.4, 1.4), shadow: { shape: 'ellipse', scale: 3, strength: 0.3 } },
            ...[[-3.2, -6], [3.2, -6], [-3.2, -17], [3.2, -17]].map(([x, z]) => box(x, z, 0.8, 0.8)),
            box(6.2, -15.5, 2.2, 1.6, 0.4), box(8.5, -18.5, 1.4, 1.2, -0.6),
            box(0, -24.5, 9.5, 3.6),
            ...[-4.5, 4.5].map(x => box(x, -22.6, 0.4, 0.4)),
            // The arched bridge over the pond (ends included), the stone
            // basin, two maples and a mossy rock group under the left maple.
            zone(-6.5, -11.5, 8.6, 2.3), box(-8.6, -4.6, 1.8, 1.4),
            ...[[-9.4, -19.5], [9.6, -24.6]].map(([x, z]) => ({ ...box(x, z, 0.8, 0.8), shadow: { shape: 'ellipse', scale: 3.4, strength: 0.28 } })),
            box(-6, -20.6, 1.9, 1.4, 0.2),
            // Clipped azalea shrubs and the deer scarer beside the basin.
            ...[[-10.7, -8], [10.7, -4.2], [10.8, -13], [-10.9, -15.6], [-6.5, -25.6], [6.7, -26]].map(([x, z]) => box(x, z, 1.3, 1.1)),
            box(-10.15, -4.3, 0.9, 0.8),
        ],
        sky: { top: '#0b1430', bottom: '#3b3a5e', stars: 0.6, moon: [0.3, 0.5, -0.81] },
        // Two broad, soft washes (before the pavilion and round the back
        // lanterns) so phones, which light only the first two points, still
        // see them; the real lights do the rest.
        pools: [[0, -20.8, 12, 5, '#ffcf90', 0.07], [0, -17, 10, 6, '#ffb066', 0.06]],
        // The two stone lanterns by the entrance, the pavilion's shoji glow
        // and the back lanterns' light on the stepping stones.
        points: [
            { position: [-3.2, 1.45, -6], color: '#ffb066', intensity: 6, distance: 7 },
            { position: [3.2, 1.45, -6], color: '#ffb066', intensity: 6, distance: 7 },
            { position: [0, 2.8, -21.2], color: '#ffc880', intensity: 22, distance: 11 },
            { position: [0, 2.2, -17], color: '#ffb066', intensity: 10, distance: 8 },
        ],
        fog: { color: '#1d2240', near: 18, far: 80 },
        light: { ambient: '#3a3d66', ambientIntensity: 0.3, sky: '#8fa6e8', ground: '#1a1a22', hemiIntensity: 0.5,
            sun: '#c8d4ff', sunIntensity: 0.45, sunPosition: [8, 18, -20] },
        spots: [
            { color: '#ffb46a', intensity: 45, position: [0, 6, -18], target: [0, 2.5, -22.8], angle: 0.7, distance: 12 },
            { color: '#ff9a5a', intensity: 25, position: [-6.5, 4, -11.5], target: [-6.5, 0, -11.5], angle: 0.9, distance: 8 },
        ],
    },
    {
        id: 'rooftop',
        name: 'Neon Rooftop',
        blurb: 'A rain-slick rooftop above a city that never sleeps',
        width: 26, length: 30, height: 30,
        screen: { position: [0, 6.8, -27.6], width: 12, height: 6.8 },
        obstacles: [
            // Water tower, HVAC units, roof access hut and billboard legs.
            box(-8.4, -18, 3.4, 3.4), box(7.8, -8.5, 3, 2, 0.1), box(8.6, -15.5, 2.4, 2.4),
            box(-8.8, -6.5, 3.8, 3.2),
            ...[-4.5, 4.5].map(x => box(x, -27.4, 0.8, 0.8)),
            // Duct run along the left parapet, pipe run along the right, vents and a dish.
            box(-11.85, -16.5, 1.6, 19.6), box(12.45, -14.5, 0.9, 25.2),
            ...[[-4.6, -10.6], [4.8, -5.6], [-6.4, -22]].map(([x, z]) => box(x, z, 0.9, 0.9)), box(-10.6, -25.4, 1.4, 1.4),
            // The lounge: loungers facing the billboard, a table, planters and light poles.
            box(7.9, -21.2, 0.9, 2, 0.89, 0.6), box(10.1, -21.2, 0.9, 2, 1.0, 0.6), box(9, -23.4, 1.2, 0.8, 0, 0.6),
            ...[[11.2, -22.1], [6.8, -22.1]].map(([x, z]) => box(x, z, 0.8, 0.8)),
            ...[[6.8, -19], [11.2, -19], [11.2, -25.2], [6.8, -25.2]].map(([x, z]) => box(x, z, 0.3, 0.3, 0, 2.9)),
            // Skylight, the garden corner's planters and bench, and the crates.
            box(3.4, -11, 1.9, 1.5, 0, 0.9), box(-11, -1.4, 2.3, 0.9, 0, 0.7), box(-8.4, -1.4, 2.3, 0.9, 0, 0.7), box(-12.2, -4.0, 0.9, 0.9),
            box(-9.7, -2.85, 1.7, 0.6, 0, 0.9), box(11.1, -2.1, 2.2, 2.0),
        ],
        sky: { top: '#05030c', bottom: '#2a1236', stars: 0.15 },
        // Real lights carry the billboard, the hut's sign, the lounge and the
        // LIVE sign; two broad, faint neon glows stand in for the tubes'
        // reflections on the wet roof.
        pools: [[-5, -21.5, 4, 8, '#ff3d9a', 0.06, 'ellipse', 0, true], [5, -21.5, 4, 8, '#38d8ff', 0.06, 'ellipse', 0, true]],
        points: [
            { position: [0, 2.6, -24.2], color: '#ffd0e8', intensity: 45, distance: 16 },
            { position: [-6.5, 3.4, -6.8], color: '#ffa040', intensity: 26, distance: 11 },
            { position: [9, 2.2, -22.4], color: '#ffc27a', intensity: 18, distance: 9 },
            { position: [11.8, 1.9, -11], color: '#ff3d9a', intensity: 14, distance: 8 },
        ],
        spill: 0.22,
        fog: { color: '#1a0f26', near: 20, far: 120 },
        light: { ambient: '#2c2042', ambientIntensity: 0.28, sky: '#ff4fb4', ground: '#081420', hemiIntensity: 0.38,
            sun: '#62c8ff', sunIntensity: 0.3, sunPosition: [-10, 14, -6] },
        spots: [
            { color: '#ff3d9a', intensity: 70, position: [-6, 7, -20], target: [0, 4, -27.6], angle: 0.7, distance: 16 },
            { color: '#38d8ff', intensity: 70, position: [6, 7, -20], target: [0, 4, -27.6], angle: 0.7, distance: 16 },
        ],
    },
    {
        id: 'aurora',
        name: 'Aurora Tundra',
        blurb: 'Northern lights over a frozen plain',
        width: 36, length: 40, height: 40,
        screen: { position: [0, 3.4, -33], width: 8, height: 5.2 },
        obstacles: [
            box(5.5, -13, 2.1, 2.1), box(-9.5, -15, 4.8, 4.8),
            ...[[-12, -26], [12.5, -24], [-4.5, -28], [15, -9]].map(([x, z]) => box(x, z, 2.6, 2.2, 0.4)),
            box(0, -33.4, 9.4, 1.2),
            // Seat logs, dog sled, canvas tent, woodpile, igloo tunnel, crystal
            // clusters beside and behind the photo, and the lake's pressure ridge.
            box(3.8, -12.5, 1.7, 0.55, -0.5, 0.45), box(6.9, -14.2, 1.7, 0.55, 0.9, 0.45),
            box(-5.4, -9.2, 1.1, 2.7, 0.35, 1), box(-14, -20.5, 3.2, 3.4, 1.14, 2.4), box(8.9, -11, 2.6, 0.9, 0.5, 0.9),
            box(-7.5, -13.9, 1.7, 1.5, 1.07, 1), box(-5.8, -33.1, 2.4, 2.2, 0, 1.6), box(5.8, -33.1, 2.4, 2.2, 0, 1.6),
            box(16.4, -23, 1.8, 5.6, 0, 1.2), box(-2.5, -36.2, 3.2, 3.2, 0, 2), box(3.5, -37, 2.8, 2.8, 0, 2),
            // Signpost, lantern pole, camera tripod, skis, ice-fishing hole and three snowy boulders.
            box(-2.9, -5.6, 1.3, 1.3, 0, 2), box(2.78, -6.4, 0.9, 0.4, 0, 2.2), box(-4.2, -21.5, 1, 1, 0, 1.6), box(4.2, -19.6, 0.8, 0.5, -0.3, 1.8),
            box(7.6, -20.6, 1.8, 1.2, 0, 0.6), box(-6.5, -5.8, 1.4, 1.2, 0.3, 0.8), box(6.8, -4.6, 1.2, 1, -0.4, 0.7), box(-12.5, -8, 1.8, 1.5, 0.2, 1),
            // The drying rack, boots and shovel by the tent, a pack by the fire, a fuel can by the woodpile.
            box(-10.72, -21.42, 2.1, 0.9, 1.14, 1.45), box(-12.0, -20.41, 0.45, 0.45, 1.34, 0.32), box(-12.41, -18.68, 0.4, 0.35, 0.6, 1.15),
            box(3.2, -12.35, 0.5, 0.45, -0.5, 0.7), box(10.35, -11.75, 0.45, 0.3, 0.5, 0.5),
        ],
        sky: { top: '#020816', bottom: '#0d2236', stars: 1, aurora: 1 },
        // The fire, tent and igloo are lit by point lights; one broad, faint aurora wash remains.
        pools: [[-3, -22, 32, 26, '#3cffb4', 0.035, 'ellipse', 0.3, true]],
        shadowStrength: 0.3,
        fog: { color: '#0c1a2a', near: 24, far: 130 },
        light: { ambient: '#22385a', ambientIntensity: 0.32, sky: '#69ffc8', ground: '#c9d8ee', hemiIntensity: 0.36,
            sun: '#9fd8ff', sunIntensity: 0.32, sunPosition: [10, 20, -30] },
        spots: [
            // High and wide, so the fire's light falls off smoothly instead of ending at a cone's rim.
            // A broad wash of aurora light from high above, and a cool light on the photo's ice.
            { color: '#9ff0d8', intensity: 110, position: [-2, 30, -18], target: [0, 0, -18], angle: 1.1, distance: 60 },
            { color: '#7fe8ff', intensity: 50, position: [0, 7.5, -24], target: [0, 2.5, -33], angle: 0.95, distance: 18 },
        ],
        // Campfire first (it flickers; phones light the first two), then the tent, the igloo and the lantern.
        points: [
            { position: [5.5, 1.1, -13], color: '#ff8a3c', intensity: 22, distance: 14 },
            { position: [-12.4, 1.1, -19.6], color: '#ffa860', intensity: 5, distance: 8 },
            { position: [-7.0, 0.8, -13.6], color: '#ffb066', intensity: 6, distance: 7 },
            { position: [2.52, 1.7, -6.4], color: '#ffc070', intensity: 4, distance: 7 },
        ],
    },
    {
        id: 'reef',
        name: 'Reef Dome',
        blurb: 'A glass dome on the sea floor',
        width: 20, length: 24, height: 9,
        screen: { position: [0, 3.5, -20.6], width: 7.6, height: 4.6 },
        obstacles: [
            box(-6.2, -9, 2.6, 2.4, 0.3), box(6.4, -13, 2.8, 2.6, -0.4), box(0, -20.9, 9.4, 1),
            box(-5, -17.5, 1.3, 1.2, 0.5), box(4.8, -5.5, 1, 1, -0.6),
            // Benches facing the photo, and the floor's corners outside the glass.
            box(-3.2, -10.5, 2.2, 0.7, 0, 0.9), box(3.2, -10.5, 2.2, 0.7, 0, 0.9),
            zone(-9.3, -1, 2, 2), zone(9.3, -1, 2, 2), zone(-9.3, -23, 2, 2), zone(9.3, -23, 2, 2),
            // The aquarium on its cabinet and the brass periscope.
            box(7.9, -8.4, 1.4, 0.7, -1.571, 1.4), box(-4.6, -4.6, 0.9, 0.9, 0, 2.4),
            // A brass bell-jar pedestal and an anchor near the entrance, then the
            // glass's curve at the four corners, stepped, so no one walks outside it.
            box(3, -3.6, 0.7, 0.7, 0, 1.4), box(-6.6, -3.8, 1.7, 1, 0.5, 0.5),
            zone(-8.44, -0.3, 3.13, 0.6), zone(8.44, -0.3, 3.13, 0.6), zone(-8.44, -23.7, 3.13, 0.6), zone(8.44, -23.7, 3.13, 0.6),
            zone(-8.79, -0.9, 2.43, 0.6), zone(8.79, -0.9, 2.43, 0.6), zone(-8.79, -23.1, 2.43, 0.6), zone(8.79, -23.1, 2.43, 0.6),
            zone(-9.09, -1.55, 1.81, 0.7), zone(9.09, -1.55, 1.81, 0.7), zone(-9.09, -22.45, 1.81, 0.7), zone(9.09, -22.45, 1.81, 0.7),
            zone(-9.41, -2.25, 1.18, 0.7), zone(9.41, -2.25, 1.18, 0.7), zone(-9.41, -21.75, 1.18, 0.7), zone(9.41, -21.75, 1.18, 0.7),
            zone(-9.68, -3.0, 0.63, 0.8), zone(9.68, -3.0, 0.63, 0.8), zone(-9.68, -21.0, 0.63, 0.8), zone(9.68, -21.0, 0.63, 0.8),
        ],
        sky: { top: '#021626', bottom: '#0b5268', water: 1 },
        // The lamps and the chest are lit by point lights; one broad, faint wash of sea light remains.
        pools: [[0, -12, 16, 20, '#5fe8ff', 0.05]],
        shadowStrength: 0.34,
        fog: { color: '#0a4258', near: 8, far: 46 },
        light: { ambient: '#1d5a6e', ambientIntensity: 0.36, sky: '#5fe0ff', ground: '#0d2a2a', hemiIntensity: 0.5,
            sun: '#b8f2ff', sunIntensity: 0.55, sunPosition: [2, 20, -10] },
        spots: [
            { color: '#7ff0ff', intensity: 60, position: [0, 8.4, -14], target: [0, 3, -20.6], angle: 0.8, distance: 14 },
            // Daylight filtering down through the glass, high and wide so it fades smoothly.
            { color: '#a8ecff', intensity: 50, position: [0, 9, -10], target: [0, 0, -11], angle: 1.25, distance: 22 },
        ],
        // Porthole lamps by the entrance first (phones light two), then the chest's glow and a lamp at the back.
        points: [
            { position: [-10.6, 1.5, -7.1], color: '#ffb878', intensity: 8, distance: 9 },
            { position: [10.6, 1.5, -7.1], color: '#ffb878', intensity: 8, distance: 9 },
            { position: [-5, 0.9, -17.5], color: '#ffcf6a', intensity: 4, distance: 5 },
            { position: [10.2, 1.5, -17.4], color: '#ffb878', intensity: 8, distance: 9 },
        ],
    },
])

const BY_ID = new Map(MUSEUM_PHOTO_THEMES.map(theme => [theme.id, theme]))

export function museumPhotoTheme(id) {
    return BY_ID.get(id) ?? null
}

function hash(text) {
    let value = 2166136261
    for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619)
    return value >>> 0
}

// The same photo always opens the same room; a development override can pin one.
export function museumPhotoThemeFor(albumId, print, override = null) {
    if (override && BY_ID.has(override)) return BY_ID.get(override)
    const key = `${albumId}:${print?.image?.id ?? print?.image?.key ?? print?.index ?? 0}`
    return MUSEUM_PHOTO_THEMES[hash(key) % MUSEUM_PHOTO_THEMES.length]
}

// The world a visitor walks in after stepping into `print` of `wing`.
export function buildMuseumPhotoRoom(wing, print, override = null) {
    const theme = museumPhotoThemeFor(wing.album.albumId, print, override)
    const { width, length, height } = theme
    const aspect = print.image?.width > 0 && print.image?.height > 0 ? print.image.width / print.image.height : 1.5
    // Fit the photo inside the theme's screen without cropping it.
    const screen = { ...theme.screen }
    if (aspect > screen.width / screen.height) screen.height = screen.width / aspect
    else screen.width = screen.height * aspect
    const bay = { front: 0, back: -length, width, length, prints: [], benches: [], plants: [] }
    const exit = { id: 'photo-exit', isExit: true, isPhotoExit: true, position: [0, ALBUM_HANG_HEIGHT - 0.25, -0.6],
        rotationY: Math.PI, normal: [0, 0, -1] }
    return {
        kind: 'photo',
        theme: theme.id,
        album: wing.album,
        print,
        image: print.image,
        count: 1,
        height,
        bays: [bay],
        // The exit portal's frame and plinth are solid.
        obstacles: [...theme.obstacles, box(0, -0.6, 2.3, 0.7)],
        portals: [exit],
        spawn: [0, MUSEUM_DIMENSIONS.eyeHeight, -3],
        screen,
        returnTo: wing,
    }
}

export function isMuseumPhotoRoom(world) {
    return world?.kind === 'photo'
}

// Prints of an album wing a visitor can step into, with the facing the focus
// test needs. Stable objects (the wing's own prints), so the jump ripple and
// the print's material share one uniform.
export function museumEnterablePrints(wing) {
    if (!wing?.bays || isMuseumPhotoRoom(wing)) return []
    return wing.bays.flatMap(bay => bay.prints).filter(print => print.image)
}

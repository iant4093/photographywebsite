import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadMuseumModel } from './museumArmDepth'
import { measureMuseumArms, MUSEUM_ARM_SCENES, museumStandingArms } from './museumArmScenes'

// The arms of real people in their real animations, against their own bodies. A
// sprint once carried everybody's hand a hand's breadth through the belly.
//
//   MUSEUM_ARMS=all npx vitest run src/components/museum/museumArmDepth.test.js
//
// prints how deep every one of the ten goes in everything they can do (some
// minutes); MUSEUM_ARMS=luca,mei does so for those.
const setting = globalThis.process?.env.MUSEUM_ARMS
const EVERYBODY = ['aisha', 'andre', 'arjun', 'emma', 'ethan', 'kenji', 'luca', 'mei', 'olivia', 'priya']
const modelOf = async id => {
    const gltf = await loadMuseumModel(readFileSync(`public/assets/museum/avatars/${id}.glb`))
    return { id, gltf, standing: museumStandingArms(gltf, id) }
}

describe('arms and the body they hang from', () => {
    // A jacket, bare arms and a skirt: where it was deepest.
    it.each(['luca', 'aisha', 'mei'])('do not go through each other: %s, on the move', async id => {
        const { gltf, standing } = await modelOf(id)
        for (const [name, limit] of [['walk 1.4', 1], ['jog 3.25', 1], ['sprint 5.3', 1], ['setting off, sprint', 1.5], ['turning left, running', 1.5]]) {
            // (A stride of each will do.)
            const { depth, part, what, turning } = measureMuseumArms(gltf, id, { ...MUSEUM_ARM_SCENES[name], warm: 1.1, seconds: 0.8 }, { standing, every: 4 })
            expect(depth * 100, `${id}, ${name}: ${part} in ${what} (cm)`).toBeLessThan(limit)
            // Kept out by carrying them differently, not by holding them still.
            if (name.startsWith('sprint')) expect(turning).toBeGreaterThan(9)
        }
    }, 120000)

    it('are noticed when they do: a hand put into the chest', async () => {
        const { gltf, standing } = await modelOf('luca')
        const still = { warm: 0.3, seconds: 0.2, at: () => ({ secondary: false }) }
        expect(measureMuseumArms(gltf, 'luca', still, { standing, every: 3 }).depth).toBeLessThan(0.01)
        const { depth, what } = measureMuseumArms(gltf, 'luca', { ...still, folded: true }, { standing, every: 3 })
        expect(depth).toBeGreaterThan(0.05)
        expect(what).toBe('torso')
    }, 120000)

    it.runIf(setting)('the whole table', async () => {
        const report = []
        for (const id of setting === 'all' ? EVERYBODY : setting.split(',')) {
            const { gltf, standing } = await modelOf(id)
            for (const [name, scene] of Object.entries(MUSEUM_ARM_SCENES)) {
                const { depth, part, what, t, sudden } = measureMuseumArms(gltf, id, scene, { standing })
                report.push(`${id.padEnd(8)}${name.padEnd(34)}${(depth * 100).toFixed(1).padStart(5)} cm  ${part ? `${part} in ${what} at ${t.toFixed(2)} s` : ''}  (sudden ${sudden.toFixed(0)})`)
            }
        }
        globalThis.process.stderr.write(`${report.join('\n')}\n`)
    }, 3600000)
})

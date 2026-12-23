/* eslint-disable react-hooks/immutability -- Fresh prints are written into one shape in place. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { stepsOf, trackGeometry, trackMaterial, writeTrack } from './winterTracks'

// Tracks in a room's snow: `old` (trackedSnow) is what was there on arrival,
// and everyone walking here leaves fresh ones, which snow over again.
const FRESH = 140
const FADING = 26
// Who else leaves some, by the name of their figure: [print, size, metres a step, how far apart the feet].
const CREATURES = { fox: ['paw', 0.62, 0.3, 0.035], deer: ['hoof', 1, 0.5, 0.08] }
// Eyes lower than this are a wheelchair's rider's.
const SEATED = 1.4

export function SnowTracks({ old, light, heightAt, visible }) {
    const scene = useThree(state => state.scene)
    const material = useMemo(() => trackMaterial(light), [light])
    const fresh = useMemo(() => trackGeometry(FRESH), [])
    const walk = useMemo(() => ({ step: stepsOf(), next: 0, looked: -10, others: [], strengths: new Float32Array(FRESH) }), [])
    useLayoutEffect(() => () => { material.dispose(); fresh.dispose() }, [material, fresh])
    const land = useRef(null)
    useLayoutEffect(() => {
        const press = (kind, size) => (x, z, turn, side, wheel = 0) => {
            const y = heightAt(x, z)
            if (y === null) return
            const { track } = fresh.attributes
            writeTrack(fresh, walk.next, wheel ? 'wheel' : kind, x, y + 0.004, z, turn, { mirror: side, long: wheel || 1, size })
            walk.next = (walk.next + 1) % FRESH
            // The oldest fill in, a little with each new one.
            for (let age = 0; age < FADING; age += 1) {
                const index = (walk.next + age) % FRESH
                for (let corner = 0; corner < 4; corner += 1) track.setW(index * 4 + corner, Math.min(track.getW(index * 4 + corner), age / FADING))
            }
            for (const attribute of Object.values(fresh.attributes)) attribute.needsUpdate = true
        }
        land.current = { boot: press('boot', 1), ...Object.fromEntries(Object.entries(CREATURES).map(([name, [kind, size]]) => [name, press(kind, size)])) }
    }, [fresh, heightAt, walk])
    useFrame(({ camera, clock }) => {
        if (!visible) return
        walk.step('self', camera.position.x, camera.position.z, land.current.boot, camera.position.y < SEATED)
        // Whoever else is here: their figures are looked up now and then.
        if (clock.elapsedTime - walk.looked > 2) {
            walk.looked = clock.elapsedTime
            walk.others.length = 0
            scene.traverse(object => { if (object.name === 'visitor-model' || CREATURES[object.name]) walk.others.push(object) })
        }
        for (const figure of walk.others) {
            if (!figure.visible) continue
            const { x, z } = figure.position
            const creature = CREATURES[figure.name]
            if (creature) {
                walk.step(figure.uuid, x, z, land.current[figure.name], false, creature[2], creature[3])
                continue
            }
            // (One's own figure, seen from behind.)
            if (Math.abs(x - camera.position.x) + Math.abs(z - camera.position.z) > 0.3) walk.step(figure.uuid, x, z, land.current.boot, Boolean(figure.getObjectByName('wheelchair')?.visible))
        }
    })
    return <group name="snow-tracks">
        {old && <mesh geometry={old} material={material} renderOrder={0.6} dispose={null} />}
        <mesh geometry={fresh} material={material} frustumCulled={false} renderOrder={0.6} />
    </group>
}

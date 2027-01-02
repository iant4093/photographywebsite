/* eslint-disable react-hooks/immutability -- The walking camera is animated in place. */
import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { paintingRipple } from '../../utils/museumPaintingRipple'
import { museumPassagePace, museumPassageRest, museumPassageRests } from '../../utils/museumPassagePace'
import { museumRests } from '../../utils/museumStill'
import { isMuseumPhotoRoom } from '../../utils/museumPhotoRooms'
import MuseumMorphPass from './MuseumMorphPass'
import { beginMuseumPassageView, endMuseumPassageView, museumPassageCamera, placeMuseumPassageView } from './museumPassageView'
import { museumPhotoRoomWarmup } from './photoRooms/museumPhotoThemeLoader'

const PASSAGE_PLAYBACK_RATE = 1.2
// Longest wait at the end of a jump for a photo room to finish warming up, and
// before the photograph for one to be built.
const WARMUP_HOLD = 1
const REST_HOLD = 5
const smooth = THREE.MathUtils.smoothstep

// `view`, `world` and `passableRoomIds` let a third-person view follow the
// player's avatar through the passage (museumPassageView).
export default function MuseumPaintingPassage({ trip, veil, reducedMotion, onRest, onCross, onReveal, onArrive, view = null, world = null, passableRoomIds = null }) {
    const { camera } = useThree()
    const home = useRef(null)
    const flight = useRef(null)
    const morph = useRef({ amount: 0, reveal: 0, focus: new THREE.Vector2() })
    // How far the picture was bent as they crossed.
    const bent = useRef(1)
    useLayoutEffect(() => {
        flight.current = null
        if (!trip) return
        const passage = beginMuseumPassageView(view?.current, camera, trip)
        const start = camera.position.clone()
        const facing = camera.quaternion.clone()
        const baseFov = camera.fov
        const focus = new THREE.Vector2(0.5, 0.5)
        let target, orientation, exitPortal
        if (trip.phase === 'jump') {
            target = new THREE.Vector3(...trip.painting.position)
            // Where to come back to: gallery -> album -> photo nests, so keep a stack.
            if (trip.destination) home.current = [...(home.current ?? []), { position: start, quaternion: facing, painting: trip.painting }]
            orientation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(start, target, camera.up))
            // Bend the frame about the painting as the frame is drawn (from behind the shoulder in third person).
            const projected = target.clone().project(passage ? view.current.camera : camera)
            focus.set((projected.x + 1) / 2, (1 - projected.y) / 2)
            // End just in front of the print so the near clip plane cannot cut
            // through it if the visitor approached from an oblique angle.
            target.lerp(start, 0.18)
        } else if (trip.destination) {
            target = new THREE.Vector3(...trip.destination.spawn)
            orientation = new THREE.Quaternion()
            exitPortal = trip.destination.portals[0]
            start.copy(target)
            start.z += 0.65
            facing.copy(orientation)
        } else {
            const saved = home.current?.at(-1)
            home.current = home.current?.slice(0, -1) ?? null
            target = saved?.position.clone() || start.clone()
            orientation = saved?.quaternion.clone() || facing.clone()
            if (saved) {
                const origin = new THREE.Vector3(...saved.painting.position)
                start.lerpVectors(origin, target, 0.15)
                facing.setFromRotationMatrix(new THREE.Matrix4().lookAt(target, origin, camera.up))
                exitPortal = saved.painting
            }
        }
        // Where the avatar steps out, for the third-person view's arrival.
        const arrival = passage && exitPortal ? { paintingId: exitPortal.id, painting: exitPortal, x: target.x, z: target.z, height: 0,
            yaw: new THREE.Euler().setFromQuaternion(orientation, 'YXZ').y } : null
        // (Its room not there yet.)
        const late = trip.phase === 'jump' && isMuseumPhotoRoom(trip.destination) && !museumPhotoRoomWarmup.ready.has(trip.destination)
        flight.current = { elapsed: 0, held: 0, late, rest: museumPassageRest(Boolean(passage)), rested: 0, start, facing, target, orientation, baseFov, focus, exitPortal, arrival }
        const uniform = paintingRipple(trip.painting)
        return () => {
            museumPhotoRoomWarmup.resting = false
            museumRests(false)
            uniform.value = -1
            camera.fov = baseFov
            camera.updateProjectionMatrix()
        }
    }, [camera, trip, view])

    useFrame((_, delta) => {
        const f = flight.current
        if (!f || (reducedMotion && !veil.current)) return
        if (f.exitPortal && onReveal) {
            onReveal(f.exitPortal, f.target, f.orientation)
            f.exitPortal = null
        }
        const jumping = trip.phase === 'jump'
        const enteringRoom = !jumping && Boolean(trip.destination)
        const duration = jumping ? 1.3 : enteringRoom ? 0.52 : 1.45
        const dt = Math.min(delta, 0.08)
        const long = reducedMotion ? 0.22 : duration
        const pace = f.late && !reducedMotion ? museumPassagePace(f.elapsed / long, f.rest) : 1
        f.elapsed += dt * PASSAGE_PLAYBACK_RATE * pace
        const t = Math.min(1, f.elapsed / long)
        if (reducedMotion) {
            if (!jumping) {
                camera.position.copy(f.target)
                camera.quaternion.copy(f.orientation)
            }
            veil.current.style.opacity = String(jumping ? t : 1 - t)
        } else {
            const strength = jumping ? smooth(t, 0, 0.91) : 1 - smooth(t, 0.08, 0.96)
            // Into a picture: rock back a hand's breadth, then plunge. Out of one:
            // step down onto the floor and let the knees take it.
            const distance = jumping ? 0.24 * t + 0.76 * t * t - 0.085 * Math.sin(Math.PI * Math.min(1, t / 0.34)) : 1 - (1 - t) ** 2.4
            camera.position.lerpVectors(f.start, f.target, distance)
            if (!jumping && !enteringRoom) camera.position.y += 0.1 * (1 - t) ** 2 - 0.085 * Math.sin(Math.PI * smooth(t, 0.32, 1))
            camera.quaternion.slerpQuaternions(f.facing, f.orientation, smooth(t, 0, jumping ? 0.5 : 1))
            // Banks as it goes through, and comes upright.
            if (!enteringRoom) camera.rotateZ((jumping ? 0.075 * Math.sin(Math.PI * smooth(t, 0.2, 1)) : -0.03 * Math.sin(Math.PI * smooth(t, 0, 0.8))))
            camera.fov = f.baseFov + (enteringRoom ? 3 : 18) * (jumping ? smooth(t, 0.35, 0.95) : strength)
            camera.updateProjectionMatrix()
            if (jumping) paintingRipple(trip.painting).value = Math.min(1, t / 0.7)
            morph.current.amount = jumping ? strength : THREE.MathUtils.lerp(bent.current, 1, smooth(t, 0, 0.6))
            morph.current.reveal = jumping ? 0 : Math.min(t / (enteringRoom ? 1 : 0.94), 1)
            const centered = smooth(t, 0, 0.5)
            morph.current.focus.set(
                THREE.MathUtils.lerp(f.focus.x, 0.5, centered),
                THREE.MathUtils.lerp(1 - f.focus.y, 0.5, centered),
            )
        }
        placeMuseumPassageView(view?.current, camera, { t, reducedMotion, world, passableRoomIds, arrival: f.arrival })
        if (f.late && (reducedMotion ? t === 1 : museumPassageRests(pace))) {
            if (!f.rested) {
                museumPhotoRoomWarmup.resting = true
                museumRests(true)
                onRest()
            }
            f.rested += delta
            if (!museumPhotoRoomWarmup.ready.has(trip.destination) && f.rested < REST_HOLD) return
            flight.current = null
            bent.current = morph.current.amount
            onCross()
            return
        }
        if (t === 1) {
            // On a slow machine the room may still be compiling: hold the
            // last moment of the jump a little rather than freeze on arrival.
            if (jumping && museumPhotoRoomWarmup.pending > 0 && f.held < WARMUP_HOLD) {
                f.held += dt
                return
            }
            flight.current = null
            bent.current = 1
            if (jumping) onCross()
            else {
                endMuseumPassageView(view?.current)
                onArrive()
            }
        }
    })
    return <MuseumMorphPass reducedMotion={reducedMotion} phase={reducedMotion ? null : trip?.phase}
        destinationBend={trip?.destination ? 0.12 : 1} motion={morph} drawFrom={view ? cam => museumPassageCamera(view, cam) : null} />
}

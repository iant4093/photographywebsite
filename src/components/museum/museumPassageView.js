import * as THREE from 'three'
import { MUSEUM_THIRD_PERSON, museumThirdPersonCamera } from '../../utils/museumThirdPerson'
import { museumVisitorArrivalFrame, museumVisitorPassageFrame } from '../../utils/museumVisitorPassage'

const smooth = THREE.MathUtils.smoothstep
const euler = new THREE.Euler(0, 0, 0, 'YXZ')
const turn = new THREE.Quaternion()
const offset = new THREE.Vector3()
const pivot = new THREE.Vector3()
const aim = new THREE.Vector3()
const look = new THREE.Matrix4()
const up = new THREE.Vector3(0, 1, 0)

// A painting passage seen from the third-person view. Going in, the chase
// camera keeps its place behind the shoulder while the player's own avatar
// walks into the frame and stretches into it (the same passage others see),
// then glides in to the eyes as the frame swallows them; coming out, the
// avatar steps out of the far portal and the camera eases back out behind
// it to where the third-person view sits, so the view hands straight back
// to the controller with no cut. With reduced motion the camera simply stays
// behind the shoulder through the fade. In first person nothing changes.
//
// `view` is the third-person view state (ImmersiveGalleryDesktop): while
// `view.passage` is set, the passage places `view.camera` and the self
// avatar reads the passage's progress from it.

// Call as the trip (or its second half) starts, before the camera moves.
export function beginMuseumPassageView(view, camera, trip) {
    if (!view) return null
    if (trip.phase !== 'jump') {
        // The second half carries on only if the first was seen from behind.
        if (!view.passage) return null
        view.passage = { ...view.passage, phase: 'reveal', progress: 0, paintingId: null, arrival: null }
        return view.passage
    }
    view.passage = null
    if (!view.wanted || !view.active || !view.camera) return null
    const inverse = camera.quaternion.clone().invert()
    view.passage = {
        phase: 'jump',
        progress: 0,
        paintingId: trip.painting.id,
        painting: trip.painting,
        // Where the avatar stood: it walks in from here (museumVisitorPassageFrame).
        pose: { x: camera.position.x, z: camera.position.z, yaw: euler.setFromQuaternion(camera.quaternion, 'YXZ').y, height: 0 },
        arrival: null,
        // Where the chase camera sits, in the eyes' own frame.
        offset: view.camera.position.clone().sub(camera.position).applyQuaternion(inverse),
        turn: inverse.multiply(view.camera.quaternion),
    }
    return view.passage
}

// Each frame, after the passage has moved the eye camera. `t` is 0..1
// through this half; `arrival` ({ paintingId, x, z, yaw }) is where the
// avatar comes out on the way in.
export function placeMuseumPassageView(view, camera, { t, reducedMotion, world, passableRoomIds, arrival }) {
    const passage = view?.passage
    if (!passage || passage.phase === 'done') return
    passage.progress = t
    const viewCamera = view.camera
    if (passage.phase === 'jump') {
        // Follow the avatar as it walks in, then glide in to the eyes as the frame swallows it.
        const amount = reducedMotion ? 1 : 1 - smooth(t, 0.5, 0.97)
        const walk = reducedMotion ? null : museumVisitorPassageFrame(passage.pose, passage.painting, t)
        pivot.copy(camera.position)
        if (walk) pivot.lerp(offset.set(walk.x, camera.position.y, walk.z), 1 - smooth(t, 0.55, 1))
        offset.copy(passage.offset).multiplyScalar(amount).applyQuaternion(camera.quaternion)
        viewCamera.position.copy(pivot).add(offset)
        if (walk) {
            // Keep both the avatar and the frame it is walking into in view
            // (the eyes turn up to the frame), then hand over to the eyes.
            const [px, py, pz] = passage.painting.position
            aim.set(walk.x, camera.position.y - 0.45, walk.z).lerp(offset.set(px, py, pz), 0.4)
            turn.setFromRotationMatrix(look.lookAt(viewCamera.position, aim, up))
            // From the view as it was, round to that aim, and on to the eyes.
            viewCamera.quaternion.copy(camera.quaternion).multiply(passage.turn).slerp(turn, smooth(t, 0, 0.3))
            viewCamera.quaternion.slerp(camera.quaternion, smooth(t, 0.55, 0.97))
        } else {
            turn.identity().slerp(passage.turn, amount)
            viewCamera.quaternion.copy(camera.quaternion).multiply(turn)
        }
        view.selfVisible = viewCamera.position.distanceTo(camera.position) > MUSEUM_THIRD_PERSON.hideSelfWithin
    } else {
        passage.arrival = arrival
        // Back out from the avatar as it steps out of the portal, to the
        // third-person view behind it where it comes to a stop.
        const amount = reducedMotion ? 1 : smooth(t, 0.04, 0.85)
        pivot.copy(camera.position)
        // The avatar comes out stretched toward the camera: keep it off the lens.
        let reach = 0
        if (arrival?.painting && !reducedMotion) {
            const out = museumVisitorArrivalFrame(arrival, arrival.painting, t)
            pivot.x = out.x
            pivot.z = out.z
            reach = 0.35 * (out.length - 1)
        }
        euler.setFromQuaternion(camera.quaternion, 'YXZ')
        const pitch = THREE.MathUtils.clamp(euler.x, -1.35, 1.35)
        const placed = museumThirdPersonCamera(world, pivot, euler.y, pitch, MUSEUM_THIRD_PERSON.distance, amount,
            passableRoomIds?.current ?? null)
        viewCamera.position.set(placed.x, placed.y, placed.z)
        viewCamera.quaternion.setFromEuler(euler.set(pitch, euler.y, 0, 'YXZ'))
        view.arm = placed.length
        view.selfVisible = Math.hypot(placed.x - pivot.x, placed.y - pivot.y, placed.z - pivot.z) > MUSEUM_THIRD_PERSON.hideSelfWithin + reach
    }
    if (viewCamera.fov !== camera.fov || viewCamera.aspect !== camera.aspect) {
        Object.assign(viewCamera, { fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far })
        viewCamera.updateProjectionMatrix()
    }
    viewCamera.updateMatrixWorld()
    view.active = true
}

// As the trip ends: the third-person view carries on from where the passage
// left it. The view holds still (and the avatar where it stepped out) until
// the trip is over and the controller takes the view back.
export function endMuseumPassageView(view) {
    if (!view?.passage) return
    if (view.passage.phase !== 'reveal') {
        view.passage = null
        return
    }
    view.progress = 1
    view.active = true
    view.passage.phase = 'done'
}

// The camera a passage frame is drawn from.
export function museumPassageCamera(view, camera) {
    const current = view?.current
    return current?.passage && current.active && current.camera ? current.camera : camera
}

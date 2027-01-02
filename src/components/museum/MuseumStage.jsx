import { extend } from '@react-three/fiber'
import * as THREE from 'three'
import { museumTouch } from '../../utils/museumLayers'
import { letGoOfStage } from './museumStageShapes'

// An album's or a photo room's own scene. It lets go of its shapes as it is taken
// out, while it is still whole: fiber takes it apart right after, before any effect
// of React's is cleaned up. `userData.gallery`: the scene it stands in.
class Stage extends THREE.Scene {
    constructor() {
        super()
        this.addEventListener('removed', () => letGoOfStage(this, this.userData.gallery, { pictures: museumTouch() }))
    }
}
const MuseumStage = extend(Stage)
export default MuseumStage

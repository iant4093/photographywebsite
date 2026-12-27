import * as THREE from 'three'
import { setCommonLit } from '../museumOneLit'
import { stoneSurface, surfaceDetail } from './kit'
import { snowMaterial } from './themes/snowDrifts'

// What several of the photo rooms are made of: worn metal and wood, stone, snow.
// One shader for all of them, always the same, so it can be built before
// anybody knows which room they will step into (museumKindling).
export const commonSurfaces = () => [surfaceDetail(new THREE.MeshStandardMaterial()), stoneSurface(new THREE.MeshStandardMaterial()), snowMaterial()]
setCommonLit(commonSurfaces)

import * as THREE from 'three'
import { stoneSurface, surfaceDetail } from './kit'
import { snowMaterial } from './themes/snowDrifts'

// What several of the photo rooms are made of: plain things, worn metal and wood,
// stone, snow. Their shaders are built before anybody knows which room they will
// step into (museumKindling).
export const commonSurfaces = () => [new THREE.MeshStandardMaterial(), surfaceDetail(new THREE.MeshStandardMaterial()), stoneSurface(new THREE.MeshStandardMaterial()), snowMaterial(), snowMaterial({ solid: true }),
    surfaceDetail(new THREE.MeshStandardMaterial({ transparent: true })), new THREE.MeshStandardMaterial({ transparent: true })]

import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { createMuseumHallSight } from '../../utils/museumDoorSight'

// What belongs to the hall, left out of a picture taken inside a room with the
// doorway out of view: hang the returned ref on each group of it. Decided as each
// picture is drawn, for the camera it is drawn from, and undone after it: to
// everybody else all of it is always there.
export function useMuseumHallInSight(rooms) {
    const scene = useThree(state => state.scene)
    const sees = useMemo(() => createMuseumHallSight(rooms), [rooms])
    const [groups] = useState(() => new Set())
    useLayoutEffect(() => leaveOutUnseen(scene, groups, sees), [groups, scene, sees])
    return useCallback(group => {
        groups.add(group)
        return () => { groups.delete(group) }
    }, [groups])
}

export function leaveOutUnseen(scene, groups, sees) {
    const show = visible => { for (const group of groups) group.visible = visible }
    // (What is drawn on a layer of its own is being got ready, seen or not.)
    scene.onBeforeRender = (renderer, _, camera) => { if (camera.layers.isEnabled(0) && !sees(camera)) show(false) }
    scene.onAfterRender = () => show(true)
    return () => {
        delete scene.onBeforeRender
        delete scene.onAfterRender
        show(true)
    }
}

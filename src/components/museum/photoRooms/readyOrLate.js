import { createElement, lazy, useState } from 'react'

// A component fetched on its own. What is here already is used as it is: a lazy
// one, even one long loaded, has React show a placeholder first and then hold the
// real thing back until 300 ms after it. For a photo room that is twice (itself
// and its theme) before anything could be got ready, and for a few things in it,
// that they come when all its shaders are made and ask for one more.
// `load`: gives the component; `.ahead()` fetches it now.
export function readyOrLate(load) {
    let Here = null
    const ahead = () => load().then(component => {
        Here = component
        return component
    })
    const Late = lazy(() => ahead().then(component => ({ default: component })))
    function MuseumRoomPart(props) {
        const [Part] = useState(() => Here ?? Late)
        return createElement(Part, props)
    }
    MuseumRoomPart.ahead = ahead
    return MuseumRoomPart
}

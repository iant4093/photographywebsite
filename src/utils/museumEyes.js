// Which cameras a frame may be drawn from: the visitor's own eyes and, in the
// third person, the one that follows behind and can look another way. What is
// left out of sight must be out of sight of both.
const eyes = { view: null }
const LIST = []

export function followMuseumView(view) {
    eyes.view = view
    return () => { if (eyes.view === view) eyes.view = null }
}

// (The same list every time, filled anew.)
export function museumEyes(camera) {
    LIST.length = 0
    LIST.push(camera)
    const view = eyes.view?.current
    if (view?.camera && (view.active || view.passage)) LIST.push(view.camera)
    return LIST
}

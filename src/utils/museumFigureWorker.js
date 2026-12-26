import { shapeMuseumFigure } from './museumSculptures'

// Models the figures one by one, the plain copy of each first (museumFigures.js).
self.onmessage = ({ data }) => {
    for (const name of data) for (const plain of [true, false]) {
        const shape = shapeMuseumFigure(name, plain)
        self.postMessage({ key: plain ? `${name}*` : name, shape }, [shape.positions.buffer, shape.normals.buffer, shape.tones.buffer])
    }
}

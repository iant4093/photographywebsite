// Three asks the browser for a canvas one can see through, whatever `alpha` it
// is given. Leaves with soft edges leave theirs a little open, and a lamp's
// glow over them then holds more light than such a pixel may: Safari's engine
// shows it as cyan and black specks. So each finished frame is made solid,
// colours untouched.
const SOLID = new Float32Array([0, 0, 0, 1])

export function solidMuseumCanvas(gl) {
    const context = gl.getContext()
    // (Through three, which remembers what the mask was.)
    gl.state.buffers.color.setMask(true)
    context.colorMask(false, false, false, true)
    context.clearBufferfv(context.COLOR, 0, SOLID)
    context.colorMask(true, true, true, true)
}

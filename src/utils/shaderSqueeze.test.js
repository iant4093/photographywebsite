import { describe, expect, it } from 'vitest'
import { squeezeShaderText } from './shaderSqueeze'

describe('the build\'s squeezed shader text', () => {
    it('drops comments, blank lines and indents', () => {
        expect(squeezeShaderText(`
            // How far it is.
            float far = length(p);

            gl_FragColor = vec4(far);
        `)).toBe('float far = length(p);\ngl_FragColor = vec4(far);')
    })

    it('leaves a directive on a line of its own wherever the piece is put', () => {
        const piece = squeezeShaderText(`
#ifdef TONE_MAPPING
gl_FragColor.rgb = toneMapping(gl_FragColor.rgb);
#endif
`)
        const lines = `a = b;${piece}c = d;`.split('\n')
        expect(lines.filter(line => line.includes('#')).every(line => /^#\w+( \w+)?$/.test(line))).toBe(true)
        expect(lines.at(-1)).toBe('c = d;')
    })
})

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'

// A build trims the line break a piece of shader text starts with (shaderSqueeze).
// One put straight after an #include then runs on from its last line, often an
// #endif, and the shader breaks in the finished site only.
const museum = join(process.cwd(), 'src/components/museum')

describe('shader text added after an include', () => {
    it('starts on a line of its own, whatever the build trims', () => {
        const files = readdirSync(museum, { recursive: true }).filter(name => /\.jsx?$/.test(name) && !name.includes('.test.'))
        expect(files.length).toBeGreaterThan(50)
        expect(files.filter(name => /#include <\w+>\$\{/.test(readFileSync(join(museum, name), 'utf8')))).toEqual([])
    })
})

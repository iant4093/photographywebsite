import { defineConfig, loadEnv, parseAst } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { thirdPartyLicenses } from './scripts/third-party-licenses.mjs'
import { minifyPublicBootstrap } from './scripts/minify-public-bootstrap.mjs'

// Shader source written as template literals reaches the GPU as written: drop
// its indentation and line comments (and, in builds, its blank lines). The GLSL
// itself is unchanged; development keeps every line where it was.
const SHADER_SOURCE = /void main|gl_FragColor|gl_Position|vec[234]\(/
function squeezeShaderLiterals() {
  let build = false
  const squeeze = (raw, afterExpression, beforeExpression) => {
    const lines = raw.split('\n')
    const kept = []
    lines.forEach((line, index) => {
      const first = index === 0 && afterExpression
      const last = index === lines.length - 1 && beforeExpression
      if (!last && !line.trimStart().startsWith('#')) line = line.replace(/\/\/.*$/, '')
      if (!first) line = line.trimStart()
      if (!last) line = line.trimEnd()
      if (line || first || last || !build) kept.push(line)
    })
    return kept.join('\n')
  }
  return {
    name: 'squeeze-shader-literals',
    enforce: 'post',
    configResolved(config) { build = config.command === 'build' },
    transform(code, id) {
      if (id.includes('/node_modules/') || !/\/src\/[^?]*\.jsx?(\?|$)/.test(id) || !SHADER_SOURCE.test(code)) return null
      let ast
      try { ast = parseAst(code) } catch { return null }
      const edits = []
      const visit = node => {
        if (Array.isArray(node)) return node.forEach(visit)
        if (!node || typeof node.type !== 'string') return
        if (node.type === 'TemplateLiteral' && SHADER_SOURCE.test(node.quasis.map(quasi => quasi.value.raw).join(''))
          && node.quasis.every(quasi => code.slice(quasi.start, quasi.end) === quasi.value.raw && !quasi.value.raw.includes('\\\n'))) {
          node.quasis.forEach((quasi, index) => {
            edits.push([quasi.start, quasi.end, squeeze(quasi.value.raw, index > 0, index < node.quasis.length - 1)])
          })
        }
        if (node.type === 'TaggedTemplateExpression') return visit(node.tag)
        for (const key of Object.keys(node)) if (key !== 'type' && typeof node[key] === 'object') visit(node[key])
      }
      visit(ast)
      if (!edits.length) return null
      let result = code
      for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) result = result.slice(0, start) + text + result.slice(end)
      return { code: result, map: null }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const mediaDomain = env.VITE_CLOUDFRONT_DOMAIN || 'iantruongphotography.com/media'
  const mediaOrigin = new URL(`https://${mediaDomain}`).origin
  // /api writes go to live data, so the dev server proxies it to production
  // only on explicit opt-in. Without it, dev /api requests fail by design.
  // Signed-cookie /private-media rides the same opt-in: its cookies are only
  // issued by production API responses, which reach the browser via this proxy.
  const apiProxy = env.VITE_DEV_PROXY_PROD === '1'
    ? {
        '/api': { target: 'https://iantruongphotography.com', changeOrigin: true },
        '/private-media': { target: 'https://iantruongphotography.com', changeOrigin: true },
      }
    : {}

  return {
    plugins: [react(), tailwindcss(), thirdPartyLicenses(), minifyPublicBootstrap(), squeezeShaderLiterals()],
    define: {
      global: 'globalThis',
    },
    optimizeDeps: {
      exclude: ['rawconvert-wasm'],
    },
    server: {
      proxy: {
        ...apiProxy,
        // Read-only media paths stay proxied for local UI work.
        '/media': {
          target: mediaOrigin,
          changeOrigin: true,
        },
        '/public-previews': {
          target: mediaOrigin,
          changeOrigin: true,
        },
        '/albums': {
          target: mediaOrigin,
          changeOrigin: true,
        },
      },
    },
    build: {
      target: 'es2020',
      cssCodeSplit: true,
      assetsInlineLimit: 4096,
      modulePreload: { polyfill: false },
      rollupOptions: {
        output: {
          entryFileNames: 'assets/app-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (id.includes('amazon-cognito-identity-js') || id.includes('@aws-crypto') || id.includes('/buffer/')) return 'vendor-auth'
            if (id.includes('hls.js')) return 'vendor-hls'
            // Keep the renderer and its React bindings in separate lazy chunks.
            // The immersive gallery is route-loaded, and combining both large
            // dependency trees made a single cold-download bottleneck.
            if (id.includes('/three/examples/')) return 'vendor-three-extras'
            if (id.includes('/three/')) return 'vendor-three-core'
            if (id.includes('@react-three/')) return 'vendor-react-three'
            if (id.includes('@marsidev/react-turnstile')) return 'vendor-turnstile'
            if (id.includes('framer-motion') || id.includes('motion-dom') || id.includes('motion-utils')) return 'vendor-motion'
            if (id.includes('react-blurhash') || id.includes('/blurhash/')) return 'vendor-imaging'
            if (id.includes('react-dom') || id.includes('react-router') || /node_modules\/react\//.test(id)) return 'vendor-react'
            return undefined
          },
        },
      },
    },
    test: {
      include: ['src/**/*.test.{js,jsx}'],
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.js'],
      // The editor's full-slider interaction case can exceed Vitest's 5 s default
      // when the complete suite is competing for CPU in CI.
      testTimeout: 10000,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{js,jsx}'],
        exclude: [
          'src/**/*.test.{js,jsx}',
          'src/test/**',
          'src/editor/vendor/**',
          // WebGL rendering is browser-QA'd; its catalog, layout, collision, and device logic remain unit tested.
          'src/pages/ImmersiveGalleryDesktop.jsx',
          'src/components/museum/**',
        ],
        reporter: ['text', 'json-summary', 'lcov', 'html'],
        reportsDirectory: 'coverage/frontend',
        thresholds: {
          lines: 80,
          statements: 80,
          functions: 80,
          branches: 80,
        },
      },
    },
  }
})

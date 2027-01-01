import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { chromium } from 'playwright'
const root = resolve('dist'), data = JSON.parse(await readFile('reports.json'))
const types = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json', '.woff2':'font/woff2', '.webp':'image/webp', '.png':'image/png' }
const server = createServer(async (req, res) => {
  let f = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname))
  try { if (!(await stat(f)).isFile()) f = resolve(root, 'index.html') } catch { f = resolve(root, 'index.html') }
  res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(await readFile(f))
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch()
async function open(width, colorScheme = 'light') {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 1000 }, deviceScaleFactor: width < 500 ? 2 : 1, isMobile: width < 500, hasTouch: width < 500, serviceWorkers: 'block', colorScheme, timezoneId: 'America/Los_Angeles' })
  const now = Math.floor(Date.now() / 1000)
  const token = use => [Buffer.from('{"alg":"none"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: 's', email: 'admin@example.test', 'cognito:groups': ['Admins'], token_use: use, iat: now, exp: now + 3600 })).toString('base64url'), 'x'].join('.')
  await context.addInitScript(({ id, access }) => {
    const p = 'CognitoIdentityServiceProvider.example-client-id', u = 'admin@example.test'
    localStorage.setItem(p + '.LastAuthUser', u)
    for (const [k, v] of Object.entries({ idToken: id, accessToken: access, refreshToken: 'x', clockDrift: '0' })) localStorage.setItem(`${p}.${u}.${k}`, v)
    localStorage.setItem('ian-photography-analytics', 'disabled')
  }, { id: token('id'), access: token('access') })
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname.startsWith('cognito-idp.')) return route.fulfill({ status: 200, contentType: 'application/x-amz-json-1.1', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ Username: 'admin@example.test', UserAttributes: [{ Name: 'email', Value: 'admin@example.test' }], UserMFASettingList: ['SOFTWARE_TOKEN_MFA'], PreferredMfaSetting: 'SOFTWARE_TOKEN_MFA' }) })
    if (url.pathname === '/api/admin/github-analytics') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data[url.searchParams.get('repo') || 'photographywebsite']) })
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ users: [], items: [], images: [], nextCursor: null, totalPhotos: 0 }) })
    if (url.origin !== origin) return route.abort()
    return route.continue()
  })
  const page = await context.newPage()
  page.on('pageerror', e => console.log('pageerror', e.message))
  await page.goto(origin + '/admin/github-analytics')
  await page.getByText('Total commits').first().waitFor()
  return page
}
async function pick(page, label) {
  await page.locator('#github-repository').click()
  await page.getByRole('option', { name: label }).first().click()
  await page.waitForTimeout(900)
}
const wide = await open(1440)
await wide.locator('#github-repository').click(); await wide.waitForTimeout(500)
await wide.screenshot({ path: 'picker.png' })
await wide.keyboard.press('End'); await wide.waitForTimeout(400)
await wide.screenshot({ path: 'picker-end.png' })
await wide.keyboard.press('Escape')
await pick(wide, 'All repos'); await wide.screenshot({ path: 'all.png' }); await wide.screenshot({ path: 'all-full.png', fullPage: true })
for (const name of ['TruongClips', 'TruongCode', 'TruongRadar']) { await wide.evaluate(() => scrollTo(0, 0)); await pick(wide, name); await wide.screenshot({ path: `${name}.png`, fullPage: true }) }
const dark = await open(1440, 'dark'); await pick(dark, 'All repos'); await dark.screenshot({ path: 'all-dark.png' })
const phone = await open(390); await pick(phone, 'All repos'); await phone.screenshot({ path: 'phone.png', fullPage: true })
await browser.close(); server.close()

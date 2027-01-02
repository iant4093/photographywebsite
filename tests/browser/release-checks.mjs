import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { chromium } from 'playwright'

// Built local artifacts only. Auth and every API call are synthetic; no AWS writes.
const root = resolve('dist')
const types = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.json':'application/json', '.wasm':'application/wasm', '.woff2':'font/woff2' }
const server = createServer(async (req, res) => {
    try {
        const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://local').pathname))
        if (!path.startsWith(root + sep) && path !== root) { res.writeHead(403).end(); return }
        let file = path
        try { if (!(await stat(file)).isFile()) file = resolve(root, 'index.html') }
        catch { if (extname(path)) { res.writeHead(404).end(); return }; file = resolve(root, 'index.html') }
        res.writeHead(200, { 'content-type':types[extname(file)] || 'application/octet-stream' })
        res.end(await readFile(file))
    } catch { res.writeHead(500).end() }
})
if (process.argv.length) { await import('./temp-proof.mjs') }
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
const clientId = process.env.VITE_COGNITO_CLIENT_ID || 'test-client-id'
const browser = await chromium.launch({ headless:true, ...(process.env.BROWSER_CHANNEL ? { channel:process.env.BROWSER_CHANNEL } : {}) })
const users = [{sub:'11111111-1111-4111-8111-111111111111',email:'first@example.test'}, {sub:'22222222-2222-4222-8222-222222222222',email:'second@example.test'}]
const outcomes = []
async function contextFor(width, authenticated = false) {
    const context = await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'})
    if (authenticated) {
        const now = Math.floor(Date.now()/1000)
        const token = use => [Buffer.from('{"alg":"none"}').toString('base64url'),Buffer.from(JSON.stringify({sub:'synthetic',email:'synthetic@example.test','cognito:groups':['Admins'],token_use:use,iat:now,exp:now+3600})).toString('base64url'),'fixture'].join('.')
        await context.addInitScript(({clientId,id,access}) => {
            const prefix=`CognitoIdentityServiceProvider.${clientId}`, username='synthetic@example.test'
            localStorage.setItem(prefix+'.LastAuthUser',username)
            for (const [key,value] of Object.entries({idToken:id,accessToken:access,refreshToken:'fixture',clockDrift:'0'})) localStorage.setItem(`${prefix}.${username}.${key}`,value)
        }, {clientId,id:token('id'),access:token('access')})
    }
    await context.addInitScript(() => localStorage.setItem('ian-photography-analytics','disabled'))
    await context.route('**/*', async route => {
        const req=route.request(), url=new URL(req.url())
        if(url.hostname.startsWith('cognito-idp.')) return route.fulfill({status:200,contentType:'application/x-amz-json-1.1',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({Username:'synthetic@example.test',UserAttributes:[{Name:'email',Value:'synthetic@example.test'}],UserMFASettingList:['SOFTWARE_TOKEN_MFA'],PreferredMfaSetting:'SOFTWARE_TOKEN_MFA'})})
        if(url.pathname.startsWith('/api/')) return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({users,items:[],images:[],nextCursor:null,totalPhotos:0})})
        if(url.origin!==origin || !['GET','HEAD'].includes(req.method())) return route.abort()
        return route.continue()
    })
    return context
}
async function openEditor(page) {
 await page.goto(origin+'/editor'); await page.getByRole('heading',{name:'Photo Editor',exact:true}).waitFor()
}
async function png(page) {
 return Buffer.from(await page.evaluate(async()=>{ const c=document.createElement('canvas');c.width=120;c.height=80;c.getContext('2d').fillRect(0,0,120,80);return Array.from(new Uint8Array(await (await new Promise(resolve=>c.toBlob(resolve,'image/png'))).arrayBuffer())) }))
}
async function saved(page) {
 return page.evaluate(()=>new Promise((resolve,reject)=>{
  const open=indexedDB.open('ian-truong-photo-editor',1);open.onerror=()=>reject(open.error)
  open.onsuccess=()=>{ const db=open.result,tx=db.transaction('session'),store=tx.objectStore('session'); let source,state
   store.get('source').onsuccess=e=>{source=e.target.result};store.get('state').onsuccess=e=>{state=e.target.result}
   tx.oncomplete=()=>{db.close();resolve({name:source?.name,sourceId:source?.sourceId,exposure:state?.state.adjustments.exposure})}
  }
 }))
}
try {
    for (const width of [1440,390]) {
        for (const mode of ['edit','delete']) {
            const context=await contextFor(width,true), page=await context.newPage(), errors=[]
            page.on('pageerror',error=>errors.push(error.message))
            let release, observed
            const held=new Promise(resolve=>{release=resolve}), accepted=new Promise(resolve=>{observed=resolve})
            let mutations=0
            await page.route('**/api/users/*', async route => {
                mutations++; observed(); await held
                await route.fulfill({contentType:'application/json',body:JSON.stringify({albumsDeleted:1,albumsUpdated:1})}).catch(()=>{})
            })
            await page.goto(origin+'/admin/users')
            await page.getByRole('rowheader',{name:users[0].email}).waitFor()
            const button=mode==='edit'?/^Change email for /:/^Remove /
            await page.getByRole('button',{name:button}).first().click()
            const dialog=page.getByRole('dialog')
            await dialog.waitFor()
            assert.equal(await dialog.locator('input').evaluate(node=>node===document.activeElement),true)
            for(let i=0;i<8;i++) { await page.keyboard.press('Tab'); assert.equal(await dialog.evaluate(node=>node.contains(document.activeElement)),true) }
            if(mode==='edit') {
                await dialog.locator('input').fill('changed@example.test')
                await dialog.getByRole('button',{name:'Save changes'}).click()
            } else {
                await dialog.locator('input').fill('confirm')
                await dialog.getByRole('button',{name:'Delete permanently'}).click()
            }
            await accepted
            await dialog.getByRole('button',{name:'Cancel'}).click()
            await page.getByRole('button',{name:button}).nth(1).click()
            release()
            await page.waitForTimeout(300)
            assert.equal(await dialog.isVisible(),true)
            assert.match(await dialog.innerText(),/second@example.test/)
            await page.keyboard.press('Escape')
            await dialog.waitFor({state:'hidden'})
            assert.equal(await page.getByRole('button',{name:button}).nth(1).evaluate(node=>node===document.activeElement),true)
            assert.equal(mutations,1); assert.deepEqual(errors,[])
            outcomes.push({width,check:mode+' dialog race/focus/escape',passed:true})
            await context.close()
        }
        {
            const context=await contextFor(width,true), page=await context.newPage()
            let release
            const held=new Promise(resolve=>{release=resolve})
            await page.route('**/api/users?*', async route => {
                if(new URL(route.request().url()).searchParams.has('paginationToken')) {
                    await held
                    return route.fulfill({status:500,contentType:'application/json',body:'{"error":"Synthetic directory outage"}'})
                }
                return route.fulfill({contentType:'application/json',body:JSON.stringify({users:[users[0]],nextCursor:'next'})})
            })
            await page.goto(origin+'/admin/users')
            await page.getByRole('rowheader',{name:users[0].email}).waitFor()
            await page.getByText(/Loading all accounts/).waitFor()
            release()
            await page.getByRole('alert').waitFor()
            assert.equal(await page.getByRole('rowheader',{name:users[0].email}).isVisible(),true)
            assert.equal(await page.getByText('No clients found.',{exact:true}).count(),0)
            outcomes.push({width,check:'incremental directory and failure preservation',passed:true})
            await context.close()
        }
        {
            const context=await contextFor(width), page=await context.newPage()
            await page.route('**/assets/Contact-*.js',route=>route.abort())
            await page.goto(origin)
            const contactNavigation=page.getByRole('link',{name:'Contact',exact:true})
            if(await contactNavigation.count()===0) await page.locator('.linen-menu-toggle').click()
            await contactNavigation.click()
            await page.getByRole('alert').filter({hasText:'This page could not be opened'}).waitFor()
            assert.ok(await page.locator('nav').count())
            await page.getByRole('link',{name:'Go to home',exact:true}).click()
            await page.getByRole('link',{name:'Explore Photos',exact:true}).waitFor()
            outcomes.push({width,check:'failed lazy route retains recovery and navigation',passed:true})
            await context.close()
        }
        {
            const context=await contextFor(width), a=await context.newPage(), errors=[]
            a.on('pageerror',error=>errors.push(error.message))
            await a.goto(origin+'/editor')
            await a.getByRole('heading',{name:'Photo Editor',exact:true}).waitFor()
            const bytes=await a.evaluate(async()=>{
                const c=document.createElement('canvas');c.width=120;c.height=80
                c.getContext('2d').fillRect(0,0,120,80)
                return Array.from(new Uint8Array(await (await new Promise(resolve=>c.toBlob(resolve,'image/png'))).arrayBuffer()))
            })
            await a.locator('input[type=file]').setInputFiles({name:'a.png',mimeType:'image/png',buffer:Buffer.from(bytes)})
            await a.getByText('120 × 80 working preview',{exact:true}).first().waitFor()
            const b=await context.newPage()
            b.on('pageerror',error=>errors.push(error.message))
            await b.goto(origin+'/editor')
            await b.getByRole('heading',{name:'Photo Editor',exact:true}).waitFor()
            await b.locator('input[type=file]').setInputFiles({name:'b.png',mimeType:'image/png',buffer:Buffer.from(bytes)})
            await b.getByText('120 × 80 working preview',{exact:true}).first().waitFor()
            await b.getByText('Saved locally',{exact:true}).waitFor()
            await a.getByRole('spinbutton',{name:'Exposure value',exact:true}).fill('2')
            await a.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
            await a.waitForTimeout(750)
            const saved=await b.evaluate(()=>new Promise((resolve,reject)=>{
                const open=indexedDB.open('ian-truong-photo-editor',1)
                open.onerror=()=>reject(open.error)
                open.onsuccess=()=>{
                    const db=open.result,tx=db.transaction('session'),store=tx.objectStore('session')
                    let source,state
                    store.get('source').onsuccess=e=>{source=e.target.result}
                    store.get('state').onsuccess=e=>{state=e.target.result}
                    tx.oncomplete=()=>{db.close();resolve({name:source.name,bound:source.sourceId===state?.sourceId,exposure:state?.state.adjustments.exposure})}
                }
            }))
            assert.deepEqual(saved,{name:'b.png',bound:true,exposure:0})
            await a.getByRole('button',{name:'Close photo',exact:true}).click()
            await a.getByText('No saved session',{exact:true}).waitFor()
            await b.reload()
            await b.getByText('Recovered locally',{exact:true}).waitFor()
            assert.equal(await b.getByText('b',{exact:true}).count(),1)
            assert.equal(await b.getByRole('spinbutton',{name:'Exposure value',exact:true}).inputValue(),'0')
            assert.deepEqual(errors,[])
            outcomes.push({width,check:'real two-tab editor recovery binding',passed:true})
            await context.close()
        }
    }
    for (const viewport of [{width:640,height:360},{width:360,height:320},{width:320,height:256},{width:640,height:360,textScale:2}]) {
        const context=await contextFor(viewport.width,true), page=await context.newPage()
        await page.setViewportSize({width:viewport.width,height:viewport.height})
        await page.goto(origin+'/admin/users')
        if (viewport.textScale) await page.evaluate(scale=>{document.documentElement.style.fontSize=`${scale*100}%`},viewport.textScale)
        await page.getByRole('button',{name:/^Remove /}).first().click()
        const dialog=page.getByRole('dialog'), panel=dialog.locator(':scope > *').first()
        await dialog.waitFor()
        await page.waitForTimeout(400)
        const bounds=await panel.boundingBox()
        assert.ok(bounds.y>=0 && bounds.y+bounds.height<=viewport.height)
        await dialog.locator('input').fill('confirm')
        const button=dialog.getByRole('button',{name:'Delete permanently'})
        await button.scrollIntoViewIfNeeded()
        const target=await button.boundingBox()
        assert.ok(target.y>=0 && target.y+target.height<=viewport.height)
        await button.focus()
        await page.keyboard.press('Tab')
        assert.equal(await dialog.evaluate(node=>node.contains(document.activeElement)),true)
        await page.keyboard.press('Escape')
        await dialog.waitFor({state:'hidden'})
        outcomes.push({...viewport,check:'short dialog scroll and keyboard containment',passed:true})
        await context.close()
    }
    for (const width of [1440,390]) {
        const context=await contextFor(width), page=await context.newPage()
        let block=true, navigations=0
        page.on('request',request=>{if(request.isNavigationRequest() && request.frame()===page.mainFrame()) navigations++})
        await page.route('**/assets/app-*.js',route=>block?route.abort():route.continue())
        await page.goto(origin+'/editor')
        const retry=page.getByRole('link',{name:'Retry opening this page',exact:true})
        await retry.waitFor()
        assert.equal(navigations,1)
        assert.ok(await page.getByText(/If the website does not open/).isVisible())
        block=false
        await retry.click()
        await page.getByRole('heading',{name:'Photo Editor',exact:true}).waitFor()
        assert.equal(await page.locator('#startup-fallback').count(),0)
        assert.equal(navigations,2)
        outcomes.push({width,check:'initial module failure and explicit recovery',passed:true})
        await context.close()
    }
 {
  const context = await contextFor(1440)
  try {
   const page = await context.newPage()
   await openEditor(page)
   const slider = page.getByRole('slider', { name: 'Exposure', exact: true })
   const value = page.getByRole('spinbutton', { name: 'Exposure value', exact: true })
   await slider.scrollIntoViewIfNeeded()
   const bounds = await slider.boundingBox()
   const start = Number(await slider.inputValue())
   const grabY = bounds.y + bounds.height / 2 - 9
   await page.mouse.move(bounds.x + bounds.width * 0.5, grabY)
   await page.locator('html[data-camera-cursor-active][data-camera-cursor-state="drag-x"]').waitFor()
   await page.mouse.down()
   await page.mouse.move(bounds.x + bounds.width * 0.8, grabY, { steps: 5 })
   await page.mouse.up()
   const adjusted = Number(await slider.inputValue())
   assert.ok(adjusted > start, 'Dragging above the visible track adjusts the slider')
   assert.equal(Number(await value.inputValue()), adjusted)
   await slider.press('ArrowLeft')
   assert.ok(Number(await slider.inputValue()) < adjusted)
   await value.hover()
   await page.locator('html[data-camera-cursor-active]').waitFor({ state: 'detached' })
   outcomes.push({check:'editor range drag target, keyboard adjustment, and custom cursor',passed:true})
  } finally { await context.close() }
 }
 for (const width of [1440,390]) {
  const context=await contextFor(width),a=await context.newPage();await openEditor(a)
  const bytes=await png(a);await a.locator('input[type=file]').setInputFiles({name:'same-photo.png',mimeType:'image/png',buffer:bytes});await a.getByText('Saved locally',{exact:true}).waitFor()
  const b=await context.newPage();await openEditor(b);await b.getByText('Recovered locally',{exact:true}).waitFor();await b.waitForTimeout(1800)
  await a.getByRole('spinbutton',{name:'Exposure value',exact:true}).fill('2');await a.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await a.waitForTimeout(1600)
  const afterA=await saved(a);assert.equal(afterA.exposure,2)
  await b.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await b.waitForTimeout(150)
  const afterB=await saved(b);assert.equal(afterB.exposure,2);assert.equal(afterB.sourceId,afterA.sourceId)
  const c=await context.newPage();await openEditor(c);await c.getByText('Recovered locally',{exact:true}).waitFor()
  const recovered=await c.getByRole('spinbutton',{name:'Exposure value',exact:true}).inputValue();assert.equal(recovered,'2')
  outcomes.push({width,check:'stale same-photo tab cannot overwrite newer edit',editedExposure:afterA.exposure,storedAfterStaleFlush:afterB.exposure,recoveredExposure:recovered,passed:true})
  await context.close()
 }
 {
  const context=await contextFor(1440),page=await context.newPage();await openEditor(page);await page.waitForTimeout(300)
  const bytes=await png(page)
  await page.evaluate(()=>{
   const original=indexedDB.open.bind(indexedDB);let delayNext=true
   indexedDB.open=(...args)=>{
    const request=original(...args);if(!delayNext)return request;delayNext=false
    return new Proxy(request,{get(target,key){return Reflect.get(target,key,target)},set(target,key,value){
     if(key==='onsuccess'){target.onsuccess=event=>{window.releaseDeferredEditorOpen=()=>value.call(target,event)};return true}
     return Reflect.set(target,key,value,target)
    }})
   }
  })
  await page.locator('input[type=file]').setInputFiles({name:'closed-photo.png',mimeType:'image/png',buffer:bytes})
  await page.getByRole('button',{name:'Close photo',exact:true}).waitFor()
  await page.waitForFunction(()=>typeof window.releaseDeferredEditorOpen==='function')
  await page.getByRole('button',{name:'Close photo',exact:true}).click();await page.getByText('No saved session',{exact:true}).waitFor()
  const afterClose=await saved(page);assert.equal(afterClose.name,undefined)
  await page.evaluate(()=>window.releaseDeferredEditorOpen());await page.waitForTimeout(250)
  const afterLateSave=await saved(page);assert.equal(afterLateSave.name,undefined)
  await page.reload();await page.getByText('No saved session',{exact:true}).waitFor()
  outcomes.push({check:'close cancels initial recovery save',afterCloseHasSource:Boolean(afterClose.name),afterLateSaveName:afterLateSave.name,recoveredAfterReload:false,passed:true})
  await context.close()
 }
    {
        const context = await contextFor(1440), page = await context.newPage()
        try {
            await page.goto(origin)
            await page.getByRole('button', { name: 'Switch to dark mode' }).click()
            await page.route('**/dark-theme.css', route => route.abort())
            await page.reload({ waitUntil: 'commit' })
            await page.getByRole('button', { name: 'Switch to light mode' }).waitFor()
            const palette = await page.locator('.linen-nav').evaluate(nav => ({
                navbar: getComputedStyle(nav).backgroundColor,
                page: getComputedStyle(nav.closest('.linen-site')).backgroundColor,
                body: getComputedStyle(document.body).backgroundColor,
            }))
            assert.deepEqual(palette, {
                navbar: 'rgba(23, 22, 19, 0.94)',
                page: 'rgb(23, 22, 19)',
                body: 'rgb(23, 22, 19)',
            })
            outcomes.push({ check: 'saved dark palette is ready on refresh', passed: true })
        } finally { await context.close() }
    }
    for (const width of [1440,390]) {
        const context=await contextFor(width),page=await context.newPage()
        await page.route('**/theme-init.js',route=>route.abort())
        await page.route('**/assets/app-*.js',route=>route.abort())
        await page.goto(origin)
        await page.getByRole('link',{name:'Retry opening this page',exact:true}).waitFor()
        assert.equal(await page.locator('#startup-fallback').isVisible(),true)
        outcomes.push({width,check:'static recovery survives both script failures',passed:true})
        await context.close()
    }
    console.log(JSON.stringify(outcomes,null,2))
} finally { await browser.close(); await new Promise(resolve=>server.close(resolve)) }

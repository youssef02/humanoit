// Launch the actual published EXE. Debugging is enabled only for this
// child process, with a fresh WebView2 profile and an OS-assigned port.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp,realpath,rm} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright-core'

const profile=await mkdtemp(join(await realpath(tmpdir()),'Humanoit-test-'))
const socket=createServer()
await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve))
const {port}=socket.address()
await new Promise(resolve=>socket.close(resolve))
const app=spawn(resolve(process.argv.includes('--packaged')?'output/desktop/windows/Humanoit.exe':'output/windows/Humanoit.exe'),[],{
  windowsHide:true,env:{...process.env,WEBVIEW2_USER_DATA_FOLDER:profile,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}
})
const stopped=new Promise(resolve=>app.once('exit',resolve))
let browser,page
try{
  const endpoint='http://127.0.0.1:'+port
  for(let attempt=0;attempt<150;attempt++){
    if(app.exitCode!==null)throw Error('Humanoit exited with code '+app.exitCode)
    await wait(200)
    if(await fetch(endpoint+'/json/version').then(r=>r.ok).catch(()=>false))break
  }
  browser=await chromium.connectOverCDP(endpoint,{timeout:10000})
  const [context]=browser.contexts()
  page=context.pages()[0]??await context.waitForEvent('page')
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(15000)
  const button=name=>page.getByRole('button',{name,exact:true})
  await button('New Project').waitFor()
  const features=await page.evaluate(()=>({
    secure:isSecureContext,folders:typeof showDirectoryPicker==='function',
    gl:!!document.createElement('canvas').getContext('webgl2'),
    storage:!!(indexedDB&&caches&&navigator.locks&&crypto.subtle)
  }))
  console.log('Desktop capabilities',features)
  assert.ok(Object.values(features).every(Boolean))
  await page.screenshot({path:'output/desktop/launcher.png'})
  await button('Explore Templates').click()
  await page.locator('.pg-welcome-project-row').first().waitFor()
  await button('Recent Projects').click()
  await button('New Project').click()
  const setup=page.getByRole('dialog',{name:'Set up Humanoit'})
  await setup.or(page.locator('html[data-ready="true"]')).first().waitFor({timeout:150000})
  if(await setup.isVisible()){
    await button('Agree and download').waitFor()
    await page.screenshot({path:'output/desktop/setup.png'})
    if(process.argv.includes('--accept-terms')){
      await button('Agree and download').click()
      await page.locator('html[data-ready="true"]').waitFor({timeout:180000})
    }else{
      await setup.getByText('Cancel').click()
      await button('New Project').waitFor()
      console.log('Setup and cancellation passed. No agreement or download was attempted.')
    }
  }
  if(!await setup.isVisible()&&await page.locator('html[data-ready="true"]').count()){
    await page.locator('input[type="range"][aria-label="Height"]').first().waitFor({state:'attached'})
    console.log('Installed character opened.')
  }
  assert.deepEqual(errors,[])
}catch(error){
  if(page)console.error(page.url(),(await page.locator('body').innerText({timeout:2000}).catch(()=>'')).slice(0,800))
  throw error
}finally{
  await browser?.close()
  if(app.exitCode===null)app.kill()
  await stopped
  if(await realpath(profile)===profile)
    await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:250})
}

import {chromium} from 'playwright-core'
import {mkdtemp,readFile,realpath,rm} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'

const profile=await mkdtemp(join(await realpath(tmpdir()),'humanoit-test-'))
const stage=await readFile('output/desktop/stage.txt','utf8')
const packaged=process.argv[2]
const exe=packaged??createRequire(import.meta.url)('electron')
const app=spawn(exe,[...packaged?[]:[stage],'--user-data-dir='+profile,'--remote-debugging-port=0',
  '--use-angle=swiftshader','--enable-unsafe-swiftshader'],{stdio:'inherit',windowsHide:true})
const stopped=new Promise(resolve=>app.once('exit',resolve))
let browser
try{
  let port
  for(let n=0;n<150&&!port;n++){
    if(app.exitCode!==null)throw Error('Desktop process exited with code '+app.exitCode)
    await wait(200)
    port=await readFile(join(profile,'DevToolsActivePort'),'utf8').then(s=>Number(s.split('\n')[0])).catch(()=>null)
  }
  assert.ok(port,'Missing desktop debug port')
  browser=await chromium.connectOverCDP('http://127.0.0.1:'+port)
  const context=browser.contexts()[0]
  const page=context.pages()[0]??await context.waitForEvent('page')
  page.on('pageerror',error=>console.error(error.message))
  const button=name=>page.getByRole('button',{name,exact:true})
  await button('New Project').waitFor({timeout:20000})
  await page.waitForFunction(async()=>{
    try{
      const response=await fetch('http://127.0.0.1:5868/v1/status',{credentials:'omit'})
      const info=await response.json()
      return info.service==='humanoit-companion'&&info.protocol===1&&info.paired===false
    }catch{return false}
  },undefined,{timeout:15000,polling:500})
  console.log('The editor can reach Companion. Pairing still requires approval.')
  assert.ok(await page.evaluate(()=>isSecureContext&&!!window.humanoitDesktop&&
    !!window.showDirectoryPicker&&!!window.crypto.subtle&&!!navigator.locks&&typeof require==='undefined'))
  await button('New Project').click()
  await button('Agree and download').waitFor({timeout:10000})
  await button('Cancel').click()
  await button('New Project').waitFor()
  console.log('Launcher, secure project environment and setup cancellation passed.')
}finally{
  await browser?.close()
  if(app.exitCode===null)app.kill()
  await stopped
  if(await realpath(profile)===profile)await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:250})
}

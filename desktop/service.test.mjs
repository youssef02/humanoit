import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PassThrough} from 'node:stream'
import {test} from 'node:test'
import {setTimeout as wait} from 'node:timers/promises'
import {serve} from './service.mjs'

const origin='http://127.0.0.1:5848'
test('the SAFE-Hair requirements hashed into installation receipts use canonical LF',async()=>{
  const root=new URL('../services/hair-python/',import.meta.url)
  const files=await readdir(root)
  assert.ok(files.includes('windows-cuda.txt')&&files.includes('windows-x64.txt'))
  for(const name of files.filter(file=>file.endsWith('.txt'))){
    const bytes=await readFile(new URL(name,root))
    assert.ok(!bytes.includes(13),'Unexpected CR in '+name)
  }
})

const status=(port,site=origin)=>fetch('http://127.0.0.1:'+port+'/v1/status',{
  headers:{Origin:site,Connection:'close'},signal:AbortSignal.timeout(2000)
})
async function freePort(){
  const socket=createServer()
  socket.listen(0,'127.0.0.1')
  await once(socket,'listening')
  const {port}=socket.address()
  await new Promise(resolve=>socket.close(resolve))
  return port
}

test('child pairs only with the desktop and leaves an existing service running',{timeout:20000},async t=>{
  const port=await freePort()
  const home=await mkdtemp(join(tmpdir(),'humanoit-service-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const start=()=>{
    const script="import {serve} from './desktop/service.mjs';serve(process.stdin,"+port+").once('listening',()=>console.log('ready'))"
    const child=spawn(process.execPath,['--input-type=module','-e',script],{
      env:{...process.env,HUMANOIT_HOME:home},stdio:['pipe','pipe','inherit'],windowsHide:true
    })
    t.after(()=>{if(child.exitCode===null)child.kill()})
    return {child,exit:once(child,'exit')}
  }
  const {child,exit}=start()
  await once(child.stdout,'data')
  const data=await (await status(port)).json()
  assert.equal(data.service,'humanoit-companion')
  assert.equal(data.paired,false)
  assert.equal((await status(port,'http://localhost:5850')).status,403)
  assert.deepEqual(await start().exit,[0,null])
  assert.equal((await status(port)).status,200)
  child.stdin.end()
  assert.deepEqual(await exit,[0,null])
  await assert.rejects(status(port))
})

test('closing the editor waits for an active background job',{timeout:6000},async t=>{
  const port=await freePort()
  const pipe=new PassThrough()
  const server=serve(pipe,port)
  await once(server,'listening')
  t.after(()=>{server.backgroundBusy=()=>false;server.close()})
  let busy=true
  server.backgroundBusy=()=>busy
  const closed=once(server,'close')
  pipe.end()
  await wait(100)
  assert.ok(server.listening)
  busy=false
  await closed
  assert.ok(!server.listening)
})

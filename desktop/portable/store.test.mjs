import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createStore} from './store.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const names=['model.json','calibration.bin','pose.student','body.student','face.student','detail.student',
  'skinning.student','layout.bin','lining.bin','studio/epic.ao','studio/epic.skin','foot.gz']
const files=Object.fromEntries(names.map(name=>[name,{sha256:hash(name),bytes:name.length}]))
const index=Buffer.from(JSON.stringify({version:1,revision:hash(JSON.stringify(files)),files}))

test('setup requires an action, verifies files, works offline and repairs only damaged objects',async t=>{
  const home=await mkdtemp(join(await realpath(tmpdir()),'humanoit-store-'))
  t.after(async()=>{if(await realpath(home)===home)await rm(home,{recursive:true})})
  let calls=0,corrupt=true
  const open=()=>createStore(home,{},{
    getIndex:async()=>index,download:async(path,pin)=>{
      calls++
      const name=names.find(n=>hash(n)===pin.sha256)
      await writeFile(path,corrupt?'?'.repeat(name.length):name)
    }
  })
  const signal=new AbortController().signal
  const store=open()
  const path='/character/manifest.json'
  assert.equal(await store.read(path),undefined)
  assert.equal(await store.read('/library/../../arbitrary'),undefined)
  assert.equal(calls,0)
  await assert.rejects(store.install(signal,()=>{}),/digest/)
  await assert.rejects(readFile(join(home,'manifest.json')),{code:'ENOENT'})
  corrupt=false
  await store.install(signal,()=>{})
  const clean=open()
  assert.deepEqual(await clean.read(path),index)
  assert.equal(String(await clean.read('/character/pose.student')),'pose.student')
  assert.equal(calls,names.length+1)
  await writeFile(join(home,hash('model.json')),'damaged')
  const repair=open()
  await assert.rejects(repair.read(path),/size/)
  await repair.install(signal,()=>{})
  assert.equal(calls,names.length+2)
})

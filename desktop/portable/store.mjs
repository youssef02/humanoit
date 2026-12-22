import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,rename,stat,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {characterRoutes} from '../../deploy/character.mjs'
import {downloadVerified} from '../../services/package-download.mjs'

const origin='https://humanoit.dev'
const index='/character/manifest.json'
const digest=data=>createHash('sha256').update(data).digest('hex')

async function fetchIndex(signal){
  const res=await fetch(origin+index,{redirect:'error',signal})
  if(!res.ok)throw Error('Character release unavailable')
  let n=0
  const chunks=[]
  for await(const bytes of res.body){
    if((n+=bytes.length)>128000)throw Error('Unexpected character release size')
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

export function createStore(root,library,{getIndex=fetchIndex,download=downloadVerified}={}){
  const manifest=join(root,'manifest.json')
  let current
  async function checked(pin){
    const path=join(root,pin.sha256)
    if((await stat(path)).size!==pin.bytes)throw Error('Invalid character file size')
    const data=await readFile(path)
    if(digest(data)!==pin.sha256)throw Error('Invalid character file digest')
    return data
  }
  async function load(bytes,install){
    const parsed=JSON.parse(bytes)
    const routes=characterRoutes(parsed)
    const pins=Object.values(parsed.files)
    const total=pins.reduce((n,pin)=>n+pin.bytes,0)
    if(total>256000000)throw Error('Unexpected character release size')
    let done=0
    for(const pin of pins){
      install?.signal.throwIfAborted()
      try{await checked(pin)}
      catch(error){
        if(!install)throw error
        const url=origin+'/character/'+pin.sha256
        await download(join(root,pin.sha256),{...pin,url},n=>install.progress((done+n)/total),install.signal)
        await checked(pin)
      }
      done+=pin.bytes
      install?.progress(done/total)
    }
    return {bytes,routes}
  }
  return {
    async install(signal,progress){
      const bytes=await getIndex(signal)
      await mkdir(root,{recursive:true,mode:0o700})
      const next=await load(bytes,{signal,progress})
      const temp=manifest+'.'+randomUUID()+'.part'
      try{
        await writeFile(temp,bytes,{flag:'wx',mode:0o600,signal})
        await rename(temp,manifest)
        current=next
      }finally{await rm(temp,{force:true})}
    },
    async read(path){
      if(path===index){
        if(!current){
          let bytes
          try{bytes=await readFile(manifest)}
          catch(error){if(error.code==='ENOENT')return;throw error}
          current=await load(bytes)
        }
        return current.bytes
      }
      const pin=current?.routes.get(path)
      if(pin)return checked(pin)
      if(!Object.hasOwn(library,path))return
      const item=library[path]
      try{return await checked(item)}
      catch{
        await mkdir(root,{recursive:true,mode:0o700})
        await download(join(root,item.sha256),{...item,url:origin+path},()=>{})
        return checked(item)
      }
    }
  }
}

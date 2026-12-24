import {app,BrowserWindow,dialog,ipcMain,Menu,net,protocol,session,shell} from 'electron'
import {readFile} from 'node:fs/promises'
import {extname,join} from 'node:path'
import {spawn} from 'node:child_process'
import {createStore} from './store.mjs'

// Intercept the Companion-compatible origin inside Chromium. No listening
// socket, renderer filesystem access or Node integration is needed.
const origin='http://127.0.0.1:5848'
const companion='http://127.0.0.1:5868'
const root=app.getAppPath()
const editor=url=>url.startsWith(origin+'/')
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json',
  '.css':'text/css','.wasm':'application/wasm','.woff':'font/woff','.woff2':'font/woff2',
  '.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.txt':'text/plain; charset=utf-8'}
const policy="frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; "+
  "connect-src 'self' data: blob: "+companion+" ws://127.0.0.1:5867 ws://127.0.0.1:15867 ws://127.0.0.1:25867"
let main,job

function startCompanion(){
  const cwd=join(app.isPackaged?process.resourcesPath:root,'Companion')
  const env={...process.env,ELECTRON_RUN_AS_NODE:'1'}
  delete env.NODE_OPTIONS
  delete env.NODE_PATH
  const child=spawn(process.execPath,[join(cwd,'desktop','service.mjs')],{
    cwd,env,stdio:['pipe','ignore','inherit'],windowsHide:true
  })
  child.on('error',()=>console.warn('Companion did not start. Offline editing is still available.'))
  app.once('will-quit',()=>child.stdin.destroy())
}

async function attachResources(){
  const library=JSON.parse(await readFile(join(root,'library.json'),'utf8'))
  const store=createStore(join(app.getPath('userData'),'Character'),library)
  const base=join(root,'ui')
  const assets=new Map(JSON.parse(await readFile(join(root,'assets.json'),'utf8')).map(key=>['/'+key,join(base,key)]))
  protocol.handle('http',async request=>{
    const url=new URL(request.url)
    if(url.origin===companion)return net.fetch(request,{bypassCustomProtocolHandlers:true})
    if(url.origin!==origin||!['GET','HEAD'].includes(request.method))return new Response(null,{status:403})
    const path=url.pathname==='/'?'/index.html':url.pathname==='/editor'?'/editor.html':url.pathname
    try{
      const bytes=assets.has(path)?await readFile(assets.get(path)):await store.read(path)
      if(!bytes)return new Response(null,{status:404})
      return new Response(request.method==='HEAD'?null:bytes,{headers:{
        'Content-Type':types[extname(path)]??(path.endsWith('/LICENSE')?'text/plain':'application/octet-stream'),
        'Content-Length':String(bytes.length),'Cache-Control':'no-store','Content-Security-Policy':policy,
        'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
      }})
    }catch{return new Response(null,{status:path.startsWith('/character/')?409:502})}
  })
  ipcMain.on('character',async(event,action)=>{
    const sender=event.sender
    if(sender!==main?.webContents||event.senderFrame!==sender.mainFrame||!editor(sender.getURL()))return
    if(action==='cancel-character'){job?.abort();return}
    if(job||action!=='install-character')return
    job=new AbortController()
    const send=data=>{
      if(!job.signal.aborted&&!sender.isDestroyed())sender.send('progress',{type:'character',...data})
    }
    try{
      await store.install(job.signal,fraction=>send({fraction,message:'Downloading and verifying… '+Math.round(fraction*100)+'%'}))
      send({ready:true})
    }catch{send({error:'Unable to install the files. Check your connection and disk space, then try again.'})}
    finally{job=null}
  })
}

function external(url){
  if(!URL.canParse(url))return
  const link=new URL(url)
  if(link.protocol==='https:'&&!link.username&&!link.password)shell.openExternal(link.href).catch(()=>{})
}
function protect(contents,child=false){
  contents.on('will-navigate',event=>{
    const url=event.url
    if(editor(url)||child&&url.startsWith(companion+'/connect?'))return
    event.preventDefault()
    external(url)
  })
  contents.on('will-redirect',event=>event.preventDefault())
  contents.setWindowOpenHandler(({url})=>{
    if(!child&&(url==='about:blank'||url.startsWith(origin+'/licenses/')))
      return {action:'allow',overrideBrowserWindowOptions:{autoHideMenuBar:true,
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}}}
    external(url)
    return {action:'deny'}
  })
  contents.on('did-create-window',window=>protect(window.webContents,true))
}
function launch(){
  main=new BrowserWindow({width:1440,height:960,minWidth:800,minHeight:540,
    icon:join(root,'ui','humanoit.png'),backgroundColor:'#1c1a18',show:false,
    webPreferences:{preload:join(root,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  protect(main.webContents)
  main.webContents.on('will-prevent-unload',event=>{
    if(dialog.showMessageBoxSync(main,{type:'warning',message:'Discard unsaved changes?',
      buttons:['Cancel','Discard'],defaultId:0,cancelId:0})===1)event.preventDefault()
  })
  main.once('ready-to-show',()=>main.show())
  main.on('closed',()=>{job?.abort();main=null})
  return main.loadURL(origin+'/')
}
async function start(){
  startCompanion()
  await attachResources()
  const permitted=new Set(['clipboard-sanitized-write','persistent-storage','pointerLock','fullscreen',
    'local-network','local-network-access','loopback-network'])
  session.defaultSession.setPermissionRequestHandler((contents,key,answer,details)=>{
    if(contents!==main?.webContents||!editor(contents.getURL())||!details.isMainFrame)return answer(false)
    if(key!=='fileSystem')return answer(permitted.has(key))
    if(!details.filePath)return answer(false)
    dialog.showMessageBox(main,{type:'question',message:details.fileAccessType==='writable'?
      'Allow Humanoit to read and write here?':'Allow Humanoit to read here?',detail:details.filePath,
      buttons:['Cancel','Allow'],cancelId:0,defaultId:0}).then(({response})=>answer(response===1),()=>answer(false))
  })
  if(process.platform==='darwin')
    Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]))
  else Menu.setApplicationMenu(null)
  await launch()
  app.on('activate',()=>{if(!main)void launch()})
}
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()})
app.whenReady().then(start).catch(error=>{dialog.showErrorBox('Humanoit could not start',error.message);app.quit()})

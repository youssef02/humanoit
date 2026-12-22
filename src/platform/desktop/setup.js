import {attr,button,div,h,icon,span} from '../../app/ui.js'
import {projectModal} from '../../app/nixie/project-dialogs.js'
import './setup.css'

// The native host checks the local inventory without contacting the publisher.
// Keep the original launcher open underneath so declining loses no work.
export async function prepareCharacter(){
  const host=window.humanoitDesktop??window.chrome.webview
  const response=await fetch('/character/manifest.json',{cache:'no-store'})
  if(response.ok)return true
  const dialog=projectModal('Set up Humanoit','Download')
  dialog.classList.add('desktop-setup')
  const terms=attr(h('a','','Review the Epic Games terms',icon('ExternalLink',14)),{
    href:'https://www.unrealengine.com/eula/unrealengine',target:'_blank',rel:'noopener'
  })
  const progress=h('progress')
  progress.hidden=true
  const message=attr(span('',''),{role:'status'})
  const error=attr(div('pg-project-error'),{role:'alert'})
  let busy=false
  const cancel=button('Cancel',()=>dialog.close(),'','pg-btn')
  const download=button('Agree and download',()=>{
    busy=true
    download.disabled=true
    progress.hidden=false
    error.textContent=''
    message.textContent='Checking the download…'
    host.postMessage('install-character')
  },'Download','pg-btn primary')
  dialog.append(div('pg-project-form',
    h('h2','',response.status===409?'Repair the character files':'Download the character files'),
    h('p','','Humanoit downloads about 86 MB from humanoit.dev and saves it on this computer. Library previews and materials download as needed.'),
    h('p','','These files include MetaHuman data. By choosing Agree and download, you accept the Epic Games terms.'),
    terms,progress,message,error,div('pg-project-form-actions',cancel,download)))
  function receive({data}){
    if(!busy||data?.type!=='character')return
    if(data.ready){
      busy=false
      dialog.close('ready')
    }else if(data.error){
      busy=false
      error.textContent=data.error
      message.textContent=''
      progress.hidden=true
      download.disabled=false
    }else{
      message.textContent=data.message
      progress.value=data.fraction
    }
  }
  const unsubscribe=host.subscribe?host.subscribe(receive):null
  if(!unsubscribe)host.addEventListener('message',receive)
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      if(unsubscribe)unsubscribe()
      else host.removeEventListener('message',receive)
      if(busy)host.postMessage('cancel-character')
      resolve(dialog.returnValue==='ready')
    })
    dialog.showModal()
    terms.focus()
  })
}

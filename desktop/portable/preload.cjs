const {contextBridge,ipcRenderer}=require('electron')
// Expose only the two setup actions. Never forward IPC events or paths.
if(process.isMainFrame&&location.origin==='http://127.0.0.1:5848'){
  contextBridge.exposeInMainWorld('humanoitDesktop',{
    postMessage(action){
      if(['install-character','cancel-character'].includes(action))ipcRenderer.send('character',action)
    },
    subscribe(receive){
      const forward=(_,data)=>receive({data})
      ipcRenderer.on('progress',forward)
      return ()=>ipcRenderer.removeListener('progress',forward)
    }
  })
}

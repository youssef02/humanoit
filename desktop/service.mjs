import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {companionServer} from '../companion/main.mjs'

// Bind before taking ownership. Another editor or a standalone Companion can
// own this port. Never stop it, replace it or grant access on the user's behalf.
export function serve(input,port=5868){
  const server=companionServer({origins:['http://127.0.0.1:5848'],port})
  server.once('error',error=>{
    if(error.code!=='EADDRINUSE')throw error
    input.destroy()
  })
  server.listen(port,'127.0.0.1',()=>{
    // The dedicated pipe also closes if the desktop host crashes. Let active
    // downloads and native jobs finish before releasing our own listener.
    function finish(){
      if(server.backgroundBusy())setTimeout(finish,1000)
      else server.close()
    }
    input.once('error',()=>input.destroy())
    input.once('end',()=>input.destroy())
    input.once('close',finish)
    input.resume()
  })
  return server
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))serve(process.stdin)

// Keep the initial screen independent of WebGL, character tables and the solver.
import './editor.css'
import {launcher} from './nixie/project-dialogs.js'
import {thankForCoffee} from './nixie/coffee.js'

export function welcome(coffeeThanks=false){
  return new Promise(resolve=>{
    launcher({closed:true,open:async choice=>{
      if(import.meta.env.HUMANOIT_DESKTOP){
        const {prepareCharacter}=await import('../platform/desktop/setup.js')
        if(!await prepareCharacter())return false
      }
      resolve(choice)
      return true
    }})
    if(coffeeThanks)thankForCoffee()
  })
}

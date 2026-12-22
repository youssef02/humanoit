// The build target sets the trust boundary, including on a localhost preview.
export const web=import.meta.env?.MODE==='web'
export const desktop=import.meta.env?.HUMANOIT_DESKTOP===true
export const savedLocation=desktop?'Saved in this app':'Saved in this browser'

// Runtime inputs replace the developer machine's private build-time hashes.
export let packVersion
export function setPackVersion(version){packVersion=version}

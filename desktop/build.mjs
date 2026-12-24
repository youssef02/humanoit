import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {copyFile,mkdir,mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'vite'
import {webObjects} from '../services/feature-objects.mjs'
import pkg from '../package.json' with {type:'json'}
import {bundleAsset} from './assets.mjs'
import {ico,png} from './icon.mjs'
import {stageShared} from '../companion/build.mjs'
import {installRuntime,targets} from '../companion/runtimes.mjs'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
process.env.HUMANOIT_DESKTOP='1'
await build({mode:'web',build:{outDir:'dist',emptyOutDir:true},logLevel:'warn'})
// Check the exact public payload before compiling it into the executable.
execFileSync(process.execPath,['scripts/package-audit.mjs'],{stdio:'inherit'})
await mkdir('output/desktop',{recursive:true})
const library=Object.fromEntries([...webObjects].map(([key,{bytes,sha256}])=>['/'+key,{bytes,sha256}]))
const files=await readFile('services/web-assets.txt','utf8')
for(const name of files.trim().split(/\r?\n/)){
  if(bundleAsset(name)||name.startsWith('humanoit'))continue
  const file=await readFile('public/'+name)
  library['/'+name]={bytes:file.length,sha256:createHash('sha256').update(file).digest('hex')}
}
for(const path of await readdir('dist',{recursive:true})){
  if(/\.(webp|jpe?g|png|bin|student)$/i.test(path))throw Error('Unexpected editor asset '+path)
}
await writeFile('output/desktop/library.json',JSON.stringify(library))
await writeFile('output/desktop/icon.png',png(1024))
const installer=process.argv.includes('--package')
const version=process.env.DESKTOP_VERSION||pkg.version
if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Expected a numeric desktop version')
if(installer)await mkdir('output/installers',{recursive:true})

// Use the reviewed Companion inventory, never a recursive copy of the
// checkout, installed runtimes, saved connections or private user assets.
const companion=join(await mkdtemp(resolve('output/desktop/service-')),'Companion')
await stageShared(companion)
await mkdir(join(companion,'desktop'))
await copyFile('desktop/service.mjs',join(companion,'desktop/service.mjs'))

if(process.platform==='win32'&&!process.argv.includes('--electron')){
  await installRuntime(companion,targets.find(target=>target.platform==='windows'))
  await writeFile('output/desktop/Humanoit.ico',ico())
  execFileSync('dotnet',['restore','desktop/Humanoit.csproj'],{stdio:'inherit'})
  const assets=JSON.parse(await readFile('desktop/obj/project.assets.json','utf8'))
  const packages=Object.keys(assets.packageFolders)[0]
  const runtime=Object.values(assets.project.frameworks)[0].downloadDependencies
  const notices=['Node.js',await readFile(join(companion,'bin/LICENSE'),'utf8')]
  for(const [name,files] of Object.entries({
    'Microsoft.Web.WebView2':['LICENSE.txt','NOTICE.txt'],
    'Microsoft.NETCore.App.Runtime.win-x64':['LICENSE.TXT','THIRD-PARTY-NOTICES.TXT'],
    'Microsoft.WindowsDesktop.App.Runtime.win-x64':['LICENSE']
  })){
    const entry=Object.keys(assets.libraries).find(k=>k.startsWith(name+'/'))
    const version=entry?.split('/')[1]??runtime.find(item=>item.name===name).version.slice(1).split(',')[0]
    notices.push(name+' '+version)
    for(const file of files)notices.push(await readFile(join(packages,name.toLowerCase(),version,file),'utf8'))
  }
  await writeFile('output/desktop/Runtime.txt',notices.join('\n\n'))
  const target=installer?'output/desktop/windows':'output/windows'
  execFileSync('dotnet',['publish','desktop/Humanoit.csproj','--no-restore','-c','Release','-o',target,
    '-p:Version='+version,'-p:CompanionRoot='+companion],{stdio:'inherit'})
  if(installer){
    const msi='output/installers/Humanoit-Desktop-'+version+'-windows-x64.msi'
    execFileSync('wix',['build','desktop/installer.wxs','-arch','x64','-d','Version='+version,
      '-pdbtype','none','-o',msi],{stdio:'inherit'})
  }
}else{
  const {portable}=await import('./portable/build.mjs')
  await portable(version,installer,companion)
}

import {build as bundle} from 'esbuild'
import {copyFile,cp,mkdtemp,readdir,readFile,symlink,unlink,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'

const require=createRequire(import.meta.url)
export async function portable(version,installer,companion){
  const stage=await mkdtemp(resolve('output/desktop/app-'))
  const ui=join(stage,'ui')
  await cp('dist',ui,{recursive:true})
  for(const name of ['humanoit.png','humanoit-favicon.png'])
    await copyFile('output/desktop/icon.png',join(ui,name))
  await copyFile('output/desktop/library.json',join(stage,'library.json'))
  await copyFile('desktop/portable/preload.cjs',join(stage,'preload.cjs'))
  const license=await readFile(require.resolve('electron/LICENSE'),'utf8')
  await writeFile(join(ui,'licenses/Runtime.txt'),'Electron\n\n'+license+'\nSee also the bundled Chromium notices.')
  const files=await readdir(ui,{recursive:true,withFileTypes:true})
  const paths=files.filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name).slice(ui.length+1).replaceAll('\\','/'))
  await writeFile(join(stage,'assets.json'),JSON.stringify(paths))
  await bundle({entryPoints:['desktop/portable/main.mjs'],platform:'node',format:'cjs',target:'node22',
    external:['electron'],bundle:true,outfile:join(stage,'main.cjs')})
  await writeFile(join(stage,'package.json'),JSON.stringify({
    name:'humanoit-desktop',version,productName:'Humanoit Desktop',description:'Desktop edition of the Humanoit character editor',
    homepage:'https://github.com/youssef02/humanoit',author:'Humanoit Desktop contributors',license:'MIT',main:'main.cjs'
  }))
  await writeFile('output/desktop/stage.txt',stage)
  if(!installer){
    await cp(companion,join(stage,'Companion'),{recursive:true})
    return
  }
  const mac=process.platform==='darwin'
  const arches=['arm64','x64']
  const targets=mac?['--mac','dir',...arches.map(arch=>'--'+arch)]:['--linux','deb','AppImage','--x64']
  const config={appId:'io.github.youssef02.humanoit',productName:'Humanoit Desktop',
    electronVersion:require('electron/package.json').version,
    directories:{output:resolve('output/installers')},npmRebuild:false,
    extraResources:[{from:companion,to:'Companion'}],
    icon:resolve('output/desktop/icon.png'),
    artifactName:'Humanoit-Desktop-'+version+'-${os}-${arch}.${ext}',
    mac:{category:'public.app-category.graphics-design',identity:'-'},
    linux:{category:'Graphics',maintainer:'youssef02 <youssef02@users.noreply.github.com>'}}
  await writeFile('output/desktop/electron.json',JSON.stringify(config))
  execFileSync(process.execPath,[require.resolve('electron-builder/cli.js'),'--projectDir',stage,
    '--config',resolve('output/desktop/electron.json'),'--publish','never',...targets],{stdio:'inherit'})
  // Create each image directly from the signed app bundle. Customizing a
  // mounted DMG in Finder can leave the build blocked on a busy volume.
  if(mac)for(const arch of arches){
    const folder=resolve('output/installers',arch==='x64'?'mac':'mac-'+arch)
    const image=resolve('output/installers','Humanoit-Desktop-'+version+'-mac-'+arch+'.dmg')
    const link=join(folder,'Applications')
    await symlink('/Applications',link)
    try{
      execFileSync('hdiutil',['create','-volname','Humanoit Desktop','-srcfolder',folder,
        '-format','UDZO','-ov',image],{stdio:'inherit'})
    }finally{await unlink(link)}
  }
}

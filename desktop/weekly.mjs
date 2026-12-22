import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {appendFileSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// All candidate work happens in the disposable, read-only plan job. The
// publisher never runs scripts from a candidate or from a build artifact.
export function prepare(cwd,upstream,bundle,now,run){
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',
    stdio:['ignore','pipe','inherit']}).trim()
  const base=git('rev-parse','HEAD')
  const upstreamSha=git('rev-parse',upstream+'^{commit}')
  let candidate=base
  if(git('merge-base',base,upstreamSha)!==upstreamSha){
    // A normal three-way merge. Any conflict, including a conflicting
    // desktop integration, stops this job before there is a remote write.
    let tree
    try{tree=git('merge-tree','--write-tree',base,upstreamSha)}
    catch(error){
      console.error(error.stdout)
      throw Error('Resolve the upstream merge conflicts on desktop and retry.')
    }
    // Keep this fork's automation. Never import scheduled jobs or change
    // the scripts that the publishing job trusts through an upstream merge.
    git('read-tree',tree)
    git('restore','--source='+base,'--staged','--','.github/workflows')
    if(git('diff','--cached','--name-only',base,'--','desktop','src/platform/desktop'))
      throw Error('Upstream changed desktop-specific files. Review the merge manually.')
    candidate=git('-c','user.name=github-actions[bot]',
      '-c','user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit-tree',git('write-tree'),'-p',base,'-p',upstreamSha,
      '-m','Merge upstream dev '+upstreamSha.slice(0,12)+' into desktop')
  }

  const last=git('describe','--first-parent','--tags','--abbrev=0','--always',
    '--match','desktop-[0-9]*','--match','v*-desktop.*',base)
  if(/^(desktop-|v.*-desktop\.)/.test(last)&&git('rev-parse',last+'^{tree}')===git('rev-parse',candidate+'^{tree}'))
    return {changed:false,upstreamSha}

  const editor=JSON.parse(git('show',candidate+':package.json')).version
  if(!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(editor))throw Error('Unexpected editor version.')
  if(!Number.isInteger(run)||run<1||run>65535)throw Error('Invalid desktop build number.')
  // Windows Installer only compares three numeric version fields. Even if
  // the editor version stays fixed, each weekly build must be upgradable.
  const version=[now.getUTCFullYear()-2000,now.getUTCMonth()+1,run].join('.')
  git('update-ref','refs/heads/weekly-candidate',candidate)
  git('bundle','create',resolve(bundle),'refs/heads/weekly-candidate')
  return {changed:true,candidate,upstreamSha,editor,version}
}

export function checksums(folder,version){
  const names=['linux-amd64.deb','linux-x86_64.AppImage','mac-arm64.dmg','mac-x64.dmg','windows-x64.msi']
    .map(suffix=>'Humanoit-Desktop-'+version+'-'+suffix)
  const files=readdirSync(folder,{withFileTypes:true})
  if(files.length!==names.length||files.some(f=>!f.isFile()||!names.includes(f.name)))
    throw Error('Unexpected or missing desktop release assets.')
  return names.map(name=>{
    const bytes=readFileSync(join(folder,name))
    if(!bytes.length)throw Error('Empty installer '+name)
    return createHash('sha256').update(bytes).digest('hex')+'  '+name+'\n'
  }).join('')
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {GITHUB_OUTPUT,GITHUB_RUN_NUMBER,RUNNER_TEMP}=process.env
  if(process.argv[2]==='prepare'){
    const result=prepare(process.cwd(),'FETCH_HEAD',join(RUNNER_TEMP,'source.bundle'),new Date(),Number(GITHUB_RUN_NUMBER))
    console.log(result.changed?'Testing desktop '+result.version+' at '+result.candidate:'Already released. No changes.')
    for(const [key,value] of Object.entries(result))appendFileSync(GITHUB_OUTPUT,key+'='+value+'\n')
  }else if(process.argv[2]==='checksums'){
    const dir=join(RUNNER_TEMP,'installers')
    writeFileSync(join(dir,'SHA256SUMS.txt'),checksums(dir,process.env.DESKTOP_VERSION))
  }else throw Error('Choose prepare or checksums.')
}

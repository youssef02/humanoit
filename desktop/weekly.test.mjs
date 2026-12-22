import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {test} from 'node:test'
import {checksums,prepare} from './weekly.mjs'

function fixture(t){
  const root=mkdtempSync(join(realpathSync(tmpdir()),'humanoit-weekly-'))
  t.after(()=>{if(realpathSync(root)===root)rmSync(root,{recursive:true,force:true})})
  const repo=join(root,'fixture')
  mkdirSync(repo)
  const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8'}).trim()
  function write(path,value){
    const file=join(repo,path)
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,value)
  }
  function commit(message){
    git('add','.')
    git('commit','-qm',message)
  }
  git('init','-q','-b','dev')
  git('config','user.name','Fixture')
  git('config','user.email','fixture@example.invalid')
  git('config','core.autocrlf','false')
  write('package.json','{"version":"1.2.0"}')
  write('editor.js','original')
  write('.github/workflows/source.yml','original')
  commit('initial')
  git('switch','-qc','desktop')
  write('desktop/main.js','desktop')
  write('.github/workflows/weekly.yml','trusted')
  commit('desktop')
  git('tag','v1.2.0-desktop.1')
  const bundle=join(root,'source.bundle')
  return {root,repo,bundle,git,write,commit,
    plan:()=>prepare(repo,'dev',bundle,new Date('2026-06-04T02:00:00Z'),14)}
}

test('unchanged weeks skip the build and desktop-only changes trigger one',t=>{
  const {plan,write,commit}=fixture(t)
  assert.equal(plan().changed,false)
  write('desktop/main.js','new desktop')
  commit('desktop change')
  assert.equal(plan().changed,true)
})

test('two-parent merge keeps the desktop and trusted workflows, clones and publishes the tested commit',t=>{
  const {git,plan,bundle,root,write,commit}=fixture(t)
  const base=git('rev-parse','HEAD')
  git('switch','-q','dev')
  write('editor.js','new upstream')
  write('.github/workflows/source.yml','upstream workflow')
  write('.github/workflows/other.yml','new upstream workflow')
  commit('new upstream')
  git('switch','-q','desktop')
  const {candidate,version,upstreamSha}=plan()
  assert.equal(version,'26.6.14')
  assert.equal(git('rev-parse','HEAD'),base)
  assert.equal(git('rev-parse',candidate+'^1'),base)
  assert.equal(git('rev-parse',candidate+'^2'),upstreamSha)
  assert.equal(git('show',candidate+':editor.js'),'new upstream')
  assert.equal(git('show',candidate+':desktop/main.js'),'desktop')
  assert.equal(git('rev-parse',candidate+':.github/workflows'),git('rev-parse',base+':.github/workflows'))
  const checkout=join(root,'checkout')
  git('clone','--quiet','--branch','weekly-candidate',bundle,checkout)
  assert.equal(git('-C',checkout,'rev-parse','HEAD'),candidate)
  git('tag','desktop-'+version,candidate)
  git('switch','-q','--detach',candidate)
  assert.equal(plan().changed,false)
})

test('merge conflicts stop before updating desktop',t=>{
  const {git,plan,write,commit}=fixture(t)
  write('editor.js','desktop integration')
  commit('desktop edit')
  const base=git('rev-parse','HEAD')
  git('switch','-q','dev')
  write('editor.js','upstream edit')
  commit('upstream edit')
  git('switch','-q','desktop')
  assert.throws(plan,/conflict/)
  assert.equal(git('rev-parse','desktop'),base)
})

test('reject missing, extra and empty assets and produce one checksum per installer',t=>{
  const {root}=fixture(t)
  const dir=join(root,'installers')
  mkdirSync(dir)
  const verify=()=>checksums(dir,'26.6.14')
  assert.throws(verify,/missing/)
  for(const name of ['linux-amd64.deb','linux-x86_64.AppImage','mac-arm64.dmg','mac-x64.dmg','windows-x64.msi'])
    writeFileSync(join(dir,'Humanoit-Desktop-26.6.14-'+name),'synthetic')
  assert.equal(verify().trim().split('\n').length,5)
  writeFileSync(join(dir,'Humanoit-Desktop-26.6.14-mac-x64.dmg'),'')
  assert.throws(verify,/Empty/)
  writeFileSync(join(dir,'extra.txt'),'extra')
  assert.throws(verify,/Unexpected/)
})

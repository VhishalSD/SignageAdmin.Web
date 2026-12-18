'use strict';
// This is the only workflow step that receives a short-lived repository token.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {tag,temp,manifest,asset}=require('./channel.cjs');
const {GITHUB_REPOSITORY:repo,GITHUB_SHA:sha,GITHUB_REF:ref}=process.env;
assert.equal(repo,'VhishalSD/SignageAdmin.Web');
assert.equal(ref,'refs/heads/migration/dotnet10-electron-core');
assert(/^[a-f0-9]{40}$/.test(sha));
const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8',timeout:240000}).trim();
const api=(route,method='GET',body)=>JSON.parse(execFileSync('gh',
    ['api','repos/'+repo+'/'+route,'--method',method,...(body?['--input','-']:[])],
    {input:body?JSON.stringify(body):undefined,encoding:'utf8',timeout:60000})||'null');
const latest=()=>api('releases/latest').id;
const refs=()=>api('git/matching-refs/tags/'+tag).filter(r=>r.ref==='refs/tags/'+tag);
const releases=()=>api('releases?per_page=100').filter(r=>r.tag_name===tag);
const stateFile=path.join(temp,'owned.json');
const report=(step,obj)=>fs.writeFileSync('results/'+step+'.json',JSON.stringify(obj,null,2));
const action=process.argv[2];
if(action==='create'){
    assert.equal(refs().length,0);
    assert.equal(releases().length,0);
    const state={tag,sha,latest:latest()};
    fs.writeFileSync(stateFile,JSON.stringify(state),{flag:'wx'});
    api('git/refs','POST',{ref:'refs/tags/'+tag,sha});
    assert.equal(refs()[0].object.sha,sha);
    const draft=api('releases','POST',{tag_name:tag,target_commitish:sha,name:'TEST ONLY – '+tag,
        body:'Automatische proef op een geïsoleerde runner. Niet installeren. Wordt automatisch verwijderd.',
        draft:true,prerelease:true,make_latest:'false'});
    state.release=draft.id;
    fs.writeFileSync(stateFile,JSON.stringify(state));
    gh('release','upload',tag,path.join(temp,manifest),path.join(temp,asset),'--repo',repo);
    const release=api('releases/'+draft.id,'PATCH',{draft:false,prerelease:true,make_latest:'false'});
    assert(release.prerelease && !release.draft && release.tag_name===tag);
    assert.deepEqual(release.assets.map(a=>a.name).sort(),[manifest,asset].sort());
    assert.equal(latest(),state.latest);
    report('published',{...state,prerelease:true,assets:release.assets.map(a=>({name:a.name,digest:a.digest,size:a.size}))});
} else if(action==='cleanup'){
    if(!fs.existsSync(stateFile))process.exit(0);
    const state=JSON.parse(fs.readFileSync(stateFile));
    assert.equal(state.tag,tag);
    assert.equal(state.sha,sha);
    const found=releases();
    assert(found.length<=1);
    for(const release of found){
        assert(release.prerelease && release.target_commitish===sha && release.tag_name===tag);
        if(state.release)assert.equal(release.id,state.release);
        api('releases/'+release.id,'DELETE');
    }
    for(const ref of refs()){
        assert.equal(ref.object.sha,sha);
        api('git/refs/tags/'+tag,'DELETE');
    }
    assert.equal(releases().length,0);
    assert.equal(refs().length,0);
    assert.equal(latest(),state.latest);
    report('cleanup',{tag,releaseRemoved:true,tagRemoved:true,unchangedLatest:state.latest});
    fs.rmSync(temp,{recursive:true,force:true});
} else throw Error('Onbekende actie');

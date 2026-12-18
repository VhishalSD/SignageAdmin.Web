'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {createRequire}=require('node:module');
const {sleep,log,url,browser,run}=require('../Practice/common.cjs');
const {_electron}=createRequire(require.resolve('../Practice/common.cjs'))('playwright-core');
const stable=require('../../Updates/release.cjs');
const {runner,tag,temp,manifest,asset,base,name,product}=require('./channel.cjs');
runner();
const local=process.env.LOCALAPPDATA;
const target=path.join(local,'Programs',name);
const root=path.join(local,name);
const vault=root+' Backups';
const exe=path.join(target,name+'.exe');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const inventory=dir=>['data/slides.json','uploads/test.png'].map(f=>sha(path.join(dir,f)));
const approved=JSON.parse(fs.readFileSync('results/build.json'));
const published=JSON.parse(fs.readFileSync('results/published.json'));
const traces=()=>fs.readFileSync(path.join(temp,'verified.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
const ps=command=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; "+command],{encoding:'utf8'}).trim();
const timeout=setTimeout(()=>{log('timeout');process.exit(1);},15*60000);
async function until(event,test,seconds=120) {
    const end=Date.now()+seconds*1000;
    while(Date.now()<end) {
        const value=await test();
        if(value){log(event);return value;}
        await sleep(1000);
    }
    throw Error('Timeout '+event);
}
async function read(endpoint='/Updates?handler=Status'){
    try {
        const response=await fetch(url+endpoint,{signal:AbortSignal.timeout(3000)});
        if(response.ok)return await response.json();
    }catch{ /* Temporary outage during restart is expected. */ }
}
async function isolation() {
    const response=await fetch('https://api.github.com/repos/VhishalSD/SignageAdmin.Web/releases/latest',
        {cache:'no-store',signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,200);
    const latest=await response.json();
    assert.equal(latest.id,published.latest);
    assert(!latest.prerelease && latest.tag_name!==tag);
    const key=stable.publicKey(fs.readFileSync(path.join(temp,'public.txt'),'utf8'));
    const res=await fetch(base+'/'+manifest,{signal:AbortSignal.timeout(30000),cache:'no-store'});
    assert.equal(res.status,200);
    const envelope=await res.json();
    const bytes=Buffer.from(envelope.payload,'base64');
    assert(crypto.verify(null,bytes,key,Buffer.from(envelope.signature,'base64')));
    const signed=JSON.parse(bytes);
    assert.equal(signed.product,product);
    assert.equal(signed.sha512,approved.sha512);
    assert.throws(()=>stable.verify(envelope,key),/Goedkeuring/);
    // This repository has no production manifest yet. An unexpected response needs review.
    await assert.rejects(stable.latest(key),/GitHub Releases HTTP 404/);
    log('isolated',{production:latest.tag_name,prerelease:tag,stableManifestStatus:404});
}
function seed() {
    for(const dir of ['data','uploads'])fs.mkdirSync(path.join(root,dir),{recursive:true});
    fs.copyFileSync('Properties/TrayIcon.png',path.join(root,'uploads','test.png'),fs.constants.COPYFILE_EXCL);
    const slides=['pand','vrije-slide'].map((Type,i)=>({Id:i+1,Titel:'PROEF '+i,Type,Bedrijf:'Reliplan',
        Afbeelding:'/uploads/test.png',IsActief:true,Volgorde:i+1,DurationSeconds:3}));
    fs.writeFileSync(path.join(root,'data','slides.json'),JSON.stringify(slides),{flag:'wx'});
    return inventory(root);
}
run(async()=>{
    const production=[path.join(local,'Programs','Signage Beheer'),path.join(local,'Signage Beheer'),
        path.join(local,'Signage Beheer Backups')];
    for(const dir of [root,vault,target,...production])assert(!fs.existsSync(dir),'Geen leeg testprofiel');
    const original=execFileSync('tzutil.exe',['/g'],{encoding:'utf8'}).trim();
    let chrome,app,profile;
    try {
        await isolation();
        const installer=path.join(temp,'initial.exe');
        assert.equal(await stable.digest(installer),approved.initial);
        execFileSync(installer,['/S','/D='+target],{timeout:300000});
        const before=seed();
        const old=sha(exe);
        const config=fs.readFileSync(path.join(target,'resources','app-update.yml'),'utf8');
        const cache=/^updaterCacheDirName:\s*([\w.-]+)\s*$/m.exec(config)?.[1];
        assert(cache && cache.includes('signageproef'));
        const download=path.join(local,cache,'pending',asset);
        assert(!fs.existsSync(download));
        log('installed-1.2.90',{before,emptyCache:true});
        const zone=ps("$now=[datetime]::UtcNow; (Get-TimeZone -ListAvailable | Where-Object { [TimeZoneInfo]::ConvertTimeFromUtc($now,$_).Hour -eq 2 } | Select-Object -First 1).Id");
        assert(zone);
        execFileSync('tzutil.exe',['/s',zone]);
        assert.equal(ps('(Get-Date).Hour'),'2');
        chrome=await browser();
        app=await _electron.launch({executablePath:exe,cwd:target,timeout:60000});
        const child=app.process();
        profile=await app.evaluate(({app})=>app.getPath('userData'));
        const main=await app.firstWindow({timeout:60000});
        await main.locator('[data-nav=updates]').click();
        const player=await chrome.newPage();
        await player.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
        await player.goto(url+'/preview/index.html');
        await player.locator('#tpl-maintenance').waitFor();
        await until('verified-release-download',async()=>{
            const s=await read();
            return s?.installed==='1.2.90' && s.state?.available==='1.2.91' &&
                s.state.progress===100 && s.state.message.includes('geverifieerd');
        },240);
        assert.equal(fs.statSync(download).size,approved.size);
        assert.equal(await stable.digest(download),approved.sha512);
        const assetHash='sha256:'+sha(download);
        assert.equal(assetHash,published.assets.find(a=>a.name===asset).digest);
        assert(traces().some(e=>e.version==='1.2.90' && e.sha512===approved.sha512));
        await main.getByText('Tijdelijke Windows-proef '+tag).waitFor();
        await main.screenshot({path:'results/download.png'});
        log('cache-verified',{assetHash,bytes:approved.size,tag});
        const session=await chrome.newPage();
        await session.goto(url+'/Updates');
        await main.close();
        for(let i=0;i<15;i++){
            assert((await read('/api/admin/status'))?.isActive);
            assert.equal((await read())?.installed,'1.2.90');
            assert.equal(child.exitCode,null);
            await sleep(5000);
        }
        log('active-session-blocked');
        const checks=traces().length;
        await session.close();
        await until('idle',async()=> (await read('/api/admin/status'))?.isActive===false);
        const start=Date.now();
        await player.locator('#tpl-reliplan').waitFor();
        await until('approval-rechecked',()=>traces().length>checks);
        assert(Date.now()-start>=55000);
        await until('old-process-exited',()=>child.exitCode!==null);
        assert.equal(child.exitCode,0);
        app=null;
        const final=await until('restart-confirmed',async()=>{
            const s=await read();
            return s?.installed==='1.2.91' && s.state?.history.some(row=>row.message.includes('1.2.91 geïnstalleerd en opnieuw gestart')) && s;
        },240);
        fs.writeFileSync('results/history.json',JSON.stringify(final,null,2));
        await until('new-host-verified-channel',()=>traces().some(e=>e.version==='1.2.91' && e.sha512===approved.sha512));
        assert.equal((await read('/api/admin/status')).isActive,false);
        assert.notEqual(sha(exe),old);
        assert(!fs.existsSync(path.join(vault,'pending')));
        const ids=fs.readdirSync(vault).filter(f=>f.endsWith('.completed'))
            .map(f=>fs.readFileSync(path.join(vault,f),'utf8').trim()).filter(v=>v!=='fresh');
        assert.equal(ids.length,1);
        assert.match(ids[0],/^[a-f0-9]{32}$/i);
        const backup=path.join(vault,ids[0]);
        assert.equal(sha(path.join(backup,'manifest.json')),fs.readFileSync(path.join(backup,'verified.sha256'),'utf8').trim().toLowerCase());
        assert.deepEqual(inventory(backup),before);
        assert.deepEqual(inventory(root),before);
        log('backup-and-data-verified',{backup:inventory(backup),after:inventory(root)});
        await player.waitForResponse(r=>r.url().includes('/data/slides.json')&&r.ok());
        for(const id of ['reliplan','vrije-slide','reliplan'])await player.locator('#tpl-'+id).waitFor();
        await player.screenshot({path:'results/resumed.png'});
        await isolation();
        for(const dir of production)assert(!fs.existsSync(dir));
        return {tag,assetHash,from:'1.2.90',to:'1.2.91',backup:true,unchanged:true,resumed:true,isolated:true};
    }finally{
        execFileSync('tzutil.exe',['/s',original]);
        if(fs.existsSync(path.join(temp,'verified.jsonl')))fs.copyFileSync(path.join(temp,'verified.jsonl'),'results/verified.jsonl');
        if(profile && fs.existsSync(path.join(profile,'update-start.log')))fs.copyFileSync(path.join(profile,'update-start.log'),'results/update-start.log');
        if(chrome)await chrome.close();
        if(app)await app.close();
    }
}).then(()=>{clearTimeout(timeout);process.exit(process.exitCode??0);});

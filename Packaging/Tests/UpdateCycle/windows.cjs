'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync,spawnSync} = require('node:child_process');
const {createRequire} = require('node:module');
const {fs, sleep, log:writeEvent, url, browser, watch, run} = require('../Practice/common.cjs');
const {_electron} = createRequire(require.resolve('../Practice/common.cjs'))('playwright-core');
const fixture = require('./fixture.cjs');
const tutorial = require('./ui.cjs');
const env = process.env;
const sourceVersion = env.TEST_SOURCE;
assert(['1.2.0','1.2.90'].includes(sourceVersion));
const legacy = sourceVersion === '1.2.0';
const targetVersion = legacy ? '1.2.1' : '1.2.91';
assert(!env.SIGNAGE_UPDATE_PUBLIC_KEY && !env.GH_TOKEN && !env.GITHUB_TOKEN);
if (process.platform!=='win32' || process.arch!=='x64' || env.GITHUB_ACTIONS!=='true' ||
    env.RUNNER_ENVIRONMENT!=='github-hosted' || env.GITHUB_REF!=='refs/heads/codex/onderhoudsarme-updates-1.2.1')
    throw Error('Alleen op de geïsoleerde Windows x64-runner van de validatiebranch.');
// Keep completed assertions available to the artifact step even on a hung desktop.
let watchdog;
function log(event, fields = {}) {
    writeEvent(event, fields);
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
        writeEvent('timeout', {lastEvent:event, resources:process.getActiveResourcesInfo()});
        fs.writeFileSync('results/summary.json', JSON.stringify({passed:false,timeoutAfter:event}));
        process.exit(1);
    }, 7*60000);
}
// Playwright drops the protocol object before emitting close. Keep the native
// process handle from launch for exit checks, including unattended updates.
const processes = new WeakMap();
async function closeDesktop(app) {
    const child=processes.get(app);
    if(child.exitCode!==null) return;
    let timer;
    try {
        await Promise.race([app.close(),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('Electron afsluiten duurt langer dan 45 seconden')),45000);
        })]);
        await waitFor('desktop-exit',()=>child.exitCode!==null,15);
        assert.equal(child.exitCode,0);
    } finally { clearTimeout(timer); }
}
const root = path.join(env.LOCALAPPDATA,'Signage Beheer');
const vault = root+' Backups';
const target = path.join(env.LOCALAPPDATA,'Programs','Signage Beheer');
const exe = path.join(target,'Signage Beheer.exe');
const guard = path.join(target,'resources','bin','SignageGuard.exe');
const hash = file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hashes = dir=>['data/slides.json','uploads/test.png'].map(f=>hash(path.join(dir,f)));
const ps = command=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; "+command],{encoding:'utf8'}).trim();

function build(version,feed) {
    log('building',{version});
    const dir=fs.mkdtempSync(path.join(env.RUNNER_TEMP,'sb-'));
    fixture.stage(dir,version,feed.url);
    const fd=fs.openSync('results/build-'+version+'.log','w');
    try {
        execFileSync(process.execPath,['Packaging/windows-x64.cjs'],{cwd:dir,timeout:15*60000,
            env:{...env,SIGNAGE_UPDATE_PUBLIC_KEY:feed.key},stdio:['ignore',fd,fd]});
    } finally { fs.closeSync(fd); }
    const builds=fs.readdirSync(path.join(dir,'bin')).filter(n=>n.startsWith('nsis-'));
    assert.equal(builds.length,1);
    const file=path.join(dir,'bin',builds[0],'bin','installer','Signage Beheer-Setup-'+version+'.exe');
    log('built',{version,sha256:hash(file)});
    return file;
}
function setup(file,fail=false) {
    const result=spawnSync(file,fail?['/S','--updated']:['/S','/D='+target],{timeout:300000});
    if(result.error) throw result.error;
    assert.equal(result.signal,null);
    assert(Number.isInteger(result.status));
    if (fail) assert.notEqual(result.status,0);
    else assert.equal(result.status,0);
    log('nsis-exit',{expectedFailure:fail,code:result.status});
}
function setHour(hour) {
    // Change only the disposable worker's time zone, never its clock or the update policy.
    const zone=ps("$now=[datetime]::UtcNow; (Get-TimeZone -ListAvailable | Where-Object { [TimeZoneInfo]::ConvertTimeFromUtc($now,$_).Hour -eq "+hour+" } | Select-Object -First 1).Id");
    assert(zone);
    execFileSync('tzutil.exe',['/s',zone]);
    assert.equal(Number(ps('(Get-Date).Hour')),hour);
    log('local-hour',{zone,hour});
}
async function waitFor(name,condition,seconds=75) {
    const until=Date.now()+seconds*1000;
    while(Date.now()<until) {
        const result=await condition();
        if(result) {log(name);return result;}
        await sleep(900);
    }
    throw Error('Timeout '+name);
}
async function read(endpoint) {
    try {
        const r=await fetch(url+endpoint,{signal:AbortSignal.timeout(2500)});
        if(r.ok)return await r.json();
    } catch { /* The backend is expected to stop during installation. */ }
}
const status=()=>read('/Updates?handler=Status');
async function launch() {
    log('launching');
    const app=await _electron.launch({executablePath:exe,cwd:target,timeout:60000});
    const child=app.process();
    const profile=await app.evaluate(({app})=>app.getPath('userData'));
    app.profilePath=profile;
    processes.set(app,child);
    child.once('exit',(code,signal)=>writeEvent('electron-closed',{pid:child.pid,code,signal}));
    const main=await app.firstWindow({timeout:60000});
    watch(main,'electron');
    await main.locator('[data-nav=updates]').waitFor();
    await waitFor('active-admin',async()=> (await read('/api/admin/status'))?.isActive);
    return {app,main};
}
async function idle() {
    await waitFor('no-admin',async()=> (await read('/api/admin/status'))?.isActive===false);
}
async function assertWaiting(active) {
    for(let i=0;i<15;i++) {
        const s=await status();
        assert.equal(s?.installed,sourceVersion);
        assert.equal(s.state.progress,100);
        assert.equal((await read('/api/admin/status'))?.isActive,active);
        assert(!s.state.pending);
        await sleep(5000);
    }
    log(active?'session-blocked':'daytime-blocked');
}
function seed() {
    for (const sub of ['data','uploads']) fs.mkdirSync(path.join(root,sub),{recursive:true});
    fs.copyFileSync('Properties/TrayIcon.png',path.join(root,'uploads','test.png'));
    const slides=['pand','vrije-slide'].map((Type,i)=>({Id:i+1,Titel:'TEST '+i,Type,Bedrijf:'Reliplan',
        Afbeelding:'/uploads/test.png',IsActief:true,Volgorde:i+1,DurationSeconds:3}));
    fs.writeFileSync(path.join(root,'data','slides.json'),JSON.stringify(slides));
    return hashes(root);
}
run(async()=>{
    for(const dir of [root,vault,target]) assert(!fs.existsSync(dir),'Testprofiel moet leeg zijn');
    const originalZone=execFileSync('tzutil.exe',['/g'],{encoding:'utf8'}).trim();
    const feed=await fixture(log,targetVersion);
    let chrome,app,profile;
    try {
        const from=build(sourceVersion,feed);
        const to=build(targetVersion,feed);
        await feed.approve(to);
        setup(from);
        const before=seed();
        const old=hash(exe);
        const installedFiles=[exe,guard,path.join(target,'resources','app.asar')];
        const installedHashes=installedFiles.map(hash);
        const errorCount=()=>fs.readdirSync(vault).filter(n=>n.endsWith('.error.txt')).length;
        const initialErrors=errorCount();
        const legacyData=path.join(target,'resources','bin','wwwroot','data');
        fs.mkdirSync(legacyData,{recursive:true});
        const broken=path.join(legacyData,'slides.json');
        fs.writeFileSync(broken,'{',{flag:'wx'});
        setup(to,true);
        assert.equal(hash(exe),old);
        assert.deepEqual(hashes(root),before);
        assert(errorCount()>initialErrors);
        assert.deepEqual(installedFiles.map(hash),installedHashes);
        fs.unlinkSync(broken);
        log('failed-nsis-preserved-installation');
        setHour(12);
        chrome=await browser();
        let main;
        ({app,main}=await launch());
        const admin=await chrome.newPage();
        watch(admin,'dashboard');
        await admin.goto(url+'/Updates');
        await waitFor('signature-rejected',async()=>feed.checks>0 && (await status())?.state?.message.startsWith('Update gestopt'));
        assert.equal(feed.downloads,0);
        await admin.locator('#updateHistory').getByText(/Update gestopt/).first().waitFor();
        assert.notEqual(await admin.textContent('#checked'),'—');
        await admin.screenshot({path:'results/rejected.png'});
        if (!legacy) {
            await tutorial(chrome,url,1440);
            await tutorial(chrome,url,390);
            log('dashboard-and-tutorial');
            await closeDesktop(app);
            await waitFor('exit-before-offline-test',async()=>!(await status()));
            feed.mode='offline';
            ({app,main}=await launch());
            await waitFor('offline-blocked',async()=> (await status())?.state?.message.startsWith('Update gestopt'));
            assert.equal(feed.downloads,0);
            await closeDesktop(app);
            await waitFor('offline-exit',async()=>!(await status()));
            feed.mode='expired';
            ({app,main}=await launch());
            await admin.reload();
            await admin.locator('#approvalExpired').waitFor({timeout:30000});
            const expired=(await status()).state;
            assert(expired.expired && expired.last.expired && !expired.available && !expired.pending);
            assert.equal(expired.last.version,targetVersion);
            assert.equal(feed.downloads,0);
            assert(await admin.isHidden('#download'));
            await admin.screenshot({path:'results/expired.png'});
            log('year-old-approval-no-download');
        }
        feed.mode='bad-file';
        await admin.locator('#checkUpdate button').click();
        await admin.getByText('Controle aangevraagd.').waitFor();
        await waitFor('tampered-download-rejected',async()=>feed.downloads===1 &&
            (await status())?.state?.history.filter(row=>row.message.startsWith('Update gestopt')).length>=2);
        assert.deepEqual(hashes(root),before);
        assert.equal(hash(exe),old);
        assert(await admin.isDisabled('#checkUpdate button'));
        await admin.close();
        await closeDesktop(app);
        await waitFor('first-exit',async()=>!(await status()));
        feed.mode='valid';
        ({app,main}=await launch());
        await main.locator('[data-nav=updates]').click();
        await main.waitForFunction(()=>{const n=document.querySelector('#download')?.value;return n>0 && n<100;},null,{timeout:60000});
        assert.equal(await main.textContent('#available'),targetVersion);
        assert((await main.textContent('#releaseNotes')).includes('<b>'+targetVersion+'</b>'));
        assert.equal(await main.locator('#releaseNotes b').count(),0);
        await main.screenshot({path:'results/download.png'});
        await waitFor('background-download',async()=> (await status())?.state?.progress===100 &&
            (await status())?.state?.message.includes('geverifieerd'));
        assert.equal(feed.downloads,2);
        await main.close();
        await idle();
        await assertWaiting(false);
        await closeDesktop(app);
        await waitFor('daytime-exit',async()=>!(await status()));
        // A real, previously verified download must not install once approval expires.
        setHour(2);
        await feed.approve(to,50000);
        const downloads=feed.downloads;
        ({app,main}=await launch());
        await waitFor('verified-cache',async()=> (await status())?.state?.progress===100);
        assert.equal(feed.downloads,downloads);
        await main.close();
        await idle();
        const blockedAt=Date.now();
        const expiryChecks=feed.checks;
        await waitFor('expired-cache-blocked',async()=>{
            const s=await status();
            return legacy ? s?.state?.message.startsWith('Update gestopt') : s?.state?.expired;
        },120);
        while(Date.now()-blockedAt<75000) await sleep(1000);
        const blocked=await status();
        assert.equal(blocked.installed,sourceVersion);
        assert(!blocked.state.pending);
        assert(feed.checks>expiryChecks);
        if (!legacy) {
            assert(blocked.state.expired && blocked.state.last.expired);
            assert.equal(blocked.state.progress,0);
            assert(!blocked.state.available);
        }
        log('expired-cache-still-blocked',{version:blocked.installed,downloads:feed.downloads});
        assert.equal(feed.downloads,downloads);
        assert.deepEqual(hashes(root),before);
        assert.deepEqual(installedFiles.map(hash),installedHashes);
        await closeDesktop(app);
        await waitFor('expired-exit',async()=>!(await status()));
        await feed.approve(to);
        log('renewed-approval',{version:targetVersion});
        ({app,main}=await launch());
        profile=app.profilePath;
        const session=await chrome.newPage();
        await session.goto(url+'/Updates');
        const player=await chrome.newPage();
        await player.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
        await player.goto(url+'/preview/index.html');
        await player.locator('#tpl-maintenance').waitFor();
        await main.close();
        await waitFor('night-ready',async()=> (await status())?.state?.progress===100);
        await assertWaiting(true);
        const checks=feed.checks;
        await session.close();
        await idle();
        await player.locator('#tpl-reliplan').waitFor();
        const start=Date.now();
        await waitFor('approval-rechecked',()=>feed.checks>checks,120);
        assert(Date.now()-start>=55000,'Te vroeg geïnstalleerd');
        const oldHost=processes.get(app);
        await waitFor('old-host-exited',()=>oldHost.exitCode!==null);
        assert.equal(oldHost.exitCode,0);
        app=null;
        const final=await waitFor('restart-confirmed',async()=>{
            const s=await status();
            return s?.installed===targetVersion && s.state?.history.some(row=>row.message.includes(targetVersion+' geïnstalleerd en opnieuw gestart')) && s;
        },240);
        fs.writeFileSync('results/history.json',JSON.stringify(final,null,2));
        await idle();
        assert.notEqual(hash(exe),old);
        assert.deepEqual(hashes(root),before);
        assert(!fs.existsSync(path.join(vault,'pending')));
        const ids=fs.readdirSync(vault).filter(n=>n.endsWith('.completed'))
            .map(n=>fs.readFileSync(path.join(vault,n),'utf8').trim()).filter(id=>id!=='fresh');
        assert.equal(ids.length,1);
        assert.match(ids[0],/^[a-f0-9]{32}$/i);
        const backup=path.join(vault,ids[0]);
        assert.equal(hash(path.join(backup,'manifest.json')),fs.readFileSync(path.join(backup,'verified.sha256'),'utf8').trim().toLowerCase());
        assert.deepEqual(hashes(backup),before);
        log('verified-backup-and-preservation',{before});
        await player.waitForResponse(r=>r.url().includes('/data/slides.json')&&r.ok());
        for(const id of ['reliplan','vrije-slide','reliplan'])await player.locator('#tpl-'+id).waitFor();
        await player.screenshot({path:'results/resumed.png'});
        await player.close();
        log('slideshow-resumed');
        // No admin window exists after the automatic restart. Stop only our isolated test processes.
        ps("Get-Process 'Signage Beheer','SignageAdmin.Web' | Where-Object { $_.Path -like ($env:LOCALAPPDATA+'\\Programs\\Signage Beheer\\*') } | Stop-Process -Force -ErrorAction SilentlyContinue");
        await waitFor('stopped-for-recovery',()=>ps("@(Get-Process 'Signage Beheer','SignageAdmin.Web' -ErrorAction SilentlyContinue).Count")==='0');
        fs.writeFileSync(path.join(root,'uploads','test.png'),'gewijzigde testinhoud');
        execFileSync(guard,['restore',ids[0],'--confirm']);
        assert.deepEqual(hashes(root),before);
        ({app,main}=await launch());
        await waitFor('restored-app-started',async()=> (await status())?.installed===targetVersion);
        await waitFor('renewed-channel-current',async()=> (await status())?.state?.message==='Geen nieuwere versie beschikbaar.');
        if (legacy) {
            for (const width of [1440,390]) await tutorial(chrome,url,width,targetVersion);
            log('upgraded-dashboard-and-tutorial');
        }
        await main.close();
        await idle();
        const restored=await chrome.newPage();
        await restored.goto(url+'/preview/index.html');
        await restored.locator('#tpl-vrije-slide').waitFor();
        assert.deepEqual(hashes(root),before);
        return {versions:[sourceVersion,targetVersion],checks:feed.checks,downloads:feed.downloads,restored:true};
    } catch (error) {
        if (profile) {
            for(const name of ['updates.json','update-start.log']) {
                const file=path.join(profile,name);
                if(fs.existsSync(file)) fs.copyFileSync(file,path.join('results',name));
            }
        }
        log('cycle-error',{error:error.stack, status:await status()});
        throw error;
    } finally {
        feed.close();
        try {
            if(app)await closeDesktop(app);
        } finally {
            execFileSync('tzutil.exe',['/s',originalZone]);
            if(chrome)await chrome.close();
        }
    }
}).then(()=>{
    clearTimeout(watchdog);
    // run() writes summary.json synchronously after every assertion and cleanup.
    // Playwright may retain an inspector socket after an externally initiated exit.
    process.exit(process.exitCode ?? 0);
});

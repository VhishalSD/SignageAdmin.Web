const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {test} = require('node:test');
const {createRequire} = require('node:module');
const {SignedProvider, publicKey, product, verify, authenticate, observeRelease, requireApproval} = require('../Updates/release.cjs');
const {validate, outsideHours, restartConfirmed} = require('../Updates/updates.cjs');
const {NsisUpdater} = createRequire(path.resolve(process.argv[2], 'package.json'))('electron-updater');
const pair = crypto.generateKeyPairSync('ed25519');
const key = publicKey(pair.publicKey.export({format:'der',type:'spki'}).toString('base64'));
const data = Buffer.from('Fictieve testversie 1.2.91');
const issued = Date.now();
function sign(overrides = {}) {
    const bytes = Buffer.from(JSON.stringify({version:'1.2.91', product, approved:true, issued,
        expires:issued+600000, size:data.length, notes:'Test', sha512:crypto.createHash('sha512').update(data).digest('base64'),
        ...overrides}));
    return {payload:bytes.toString('base64'),signature:crypto.sign(null,bytes,pair.privateKey).toString('base64')};
}

test('Afgekeurde, vervalste en verlopen updates', () => {
    assert.throws(() => verify(sign(), crypto.generateKeyPairSync('ed25519').publicKey));
    assert.throws(() => verify({...sign(),payload:sign({notes:'Anders'}).payload}, key));
    for (const fields of [{approved:false},{product:'ander'},{version:'1.2.91-beta'},{version:'../test'},{expires:issued-1}])
        assert.throws(() => verify(sign(fields), key));
});
test('Lokaal installatievenster', () => {
    for (let h=0;h<24;h++) assert.equal(outsideHours(new Date(2026,1,1,h)),[2,3,4].includes(h));
});
test('electron-updater met gesimuleerde GitHub Releases en download', async t => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'update-test-'));
    const original = global.fetch;
    t.after(() => {global.fetch=original; fs.rmSync(dir,{recursive:true,force:true});});
    const config = path.join(dir,'app-update.yml');
    fs.writeFileSync(config,'updaterCacheDirName: test-cache\n');
    const app = {version:'1.2.90',isPackaged:true,whenReady:async()=>{},userDataPath:dir,
        baseCachePath:dir,appUpdateConfigPath:config,onQuit:()=>assert.fail('Geen installatie bij afsluiten')};
    const updater = new NsisUpdater({provider:'custom',updateProvider:SignedProvider,key}, app);
    updater.autoDownload = updater.autoInstallOnAppQuit = updater.allowDowngrade = false;
    updater.disableWebInstaller = updater.disableDifferentialDownload = true;
    updater.logger = null;
    let envelope;
    global.fetch = async url => {
        assert.equal(url,'https://github.com/VhishalSD/SignageAdmin.Web/releases/latest/download/signage-update.json');
        return Response.json(envelope);
    };
    for (const version of ['1.2.89','1.2.90','1.2.91']) {
        envelope=sign({version});
        assert.equal((await updater.checkForUpdates()).isUpdateAvailable, version==='1.2.91');
    }
    updater.httpExecutor = {download:async(url,destination,options)=>{
        assert.equal(url.href,'https://github.com/VhishalSD/SignageAdmin.Web/releases/download/v1.2.91/Signage-Beheer-Setup-1.2.91.exe');
        assert.equal(options.sha512,verify(envelope,key).sha512);
        fs.writeFileSync(destination,data);
    }};
    const [file]=await updater.downloadUpdate();
    await validate(file,verify(envelope,key));
    fs.writeFileSync(file,Buffer.alloc(data.length));
    await assert.rejects(validate(file,verify(envelope,key)));
    envelope=sign({approved:false});
    await assert.rejects(updater.checkForUpdates());
});

test('Herstart vereist doelversie en bevestigde NSIS-uitkomst', () => {
    assert(restartConfirmed('1.2.91', '1.2.91', '0'));
    assert(!restartConfirmed('1.2.91', '1.2.90', '0'));
    assert(!restartConfirmed('1.2.91', '1.2.91', '23'));
    assert(!restartConfirmed('1.2.91', '1.2.91', undefined));
});

test('Offline goedkeuring bindt handtekening aan het gecontroleerde bestand', async t => {
    const {execFileSync} = require('node:child_process');
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'approval-test-'));
    t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
    const file = path.join(dir,'sample.exe');
    fs.writeFileSync(file,data);
    fs.writeFileSync(path.join(dir,'notes.txt'),'Testversie');
    const run = command => execFileSync(process.execPath,[path.join(__dirname,'../approve-update.cjs'),
        command,'1.2.91',file,'notes.txt'],{cwd:dir,stdio:'pipe',env:{...process.env,
            SIGNAGE_UPDATE_PUBLIC_KEY:key.export({format:'der',type:'spki'}).toString('base64')}});
    run('prepare');
    const bytes = fs.readFileSync(path.join(dir,'approval.json'));
    fs.writeFileSync(path.join(dir,'approval.sig'), crypto.sign(null,bytes,pair.privateKey));
    fs.writeFileSync(file,Buffer.alloc(data.length));
    assert.throws(()=>run('seal'));
    fs.writeFileSync(file,data);
    run('seal');
    await validate(file,verify(JSON.parse(fs.readFileSync(path.join(dir,'signage-update.json'))),key));
});

const day = 86400000;
test('Compatibel v1-manifest: echtheid, 30/90 dagen en exacte vervalgrens', () => {
    for (const days of [30,90]) {
        const expires = issued + days * day;
        const envelope = sign({expires});
        const info = authenticate(envelope,key);
        assert.equal(verify(envelope,key,expires-1).version,'1.2.91');
        assert.throws(()=>verify(envelope,key,expires),{code:'APPROVAL_EXPIRED'});
        assert.throws(()=>requireApproval(info,issued-1));
        assert.throws(()=>observeRelease(info,'1.2.90',null,issued-1));
        assert.throws(()=>authenticate({...envelope,payload:sign({notes:'Vervalst'}).payload},key),/handtekening/);
    }
    for (const expires of [issued,issued-1,issued+90*day+1])
        assert.throws(()=>authenticate(sign({expires}),key));
});

test('Geen downgrade, hergebruik van oude goedkeuring of andere installer onder dezelfde versie', () => {
    const read = fields => authenticate(sign(fields),key);
    const first = read({});
    const last = JSON.parse(JSON.stringify(observeRelease(first,'1.2.90',null,issued)));
    assert.equal(observeRelease(first,'1.2.90',last,issued),last);
    assert.throws(()=>observeRelease(first,'1.2.92',null,issued),{code:'STALE_RELEASE'});
    for (const fields of [{version:'1.2.9',issued:issued+1},{version:'1.3.0',issued:issued-1},
        {notes:'Conflict'},{issued:issued+1,sha512:Buffer.alloc(64).toString('base64')}]) {
        assert.throws(()=>observeRelease(read(fields),'1.2.1',last,issued+1),{code:'STALE_RELEASE'});
    }
    const renewed = observeRelease(read({issued:issued+1}),'1.2.90',last,issued+1);
    assert.throws(()=>observeRelease(first,'1.2.90',renewed,issued+2),{code:'STALE_RELEASE'});
    assert.equal(observeRelease(read({version:'1.2.100',issued:issued+2}),'1.2.91',renewed,issued+2).version,'1.2.100');
});

test('Na een jaar offline: geen installatie uit cache, wel herstel met nieuwe goedkeuring', async t => {
    const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'offline-test-'));
    const file=path.join(dir,'cached.exe');
    fs.writeFileSync(file,data);
    const old = issued-365*day;
    const past = sign({issued:old,expires:old+30*day});
    const cached = verify(past,key,old);
    await assert.rejects(validate(file,cached),{code:'APPROVAL_EXPIRED'});
    const original=global.fetch;
    t.after(()=>{global.fetch=original;fs.rmSync(dir,{recursive:true,force:true});});
    for (const installed of ['1.2.90','1.2.91']) {
        let last=observeRelease(cached,installed,null,old);
        const provider = new SignedProvider({key,observe:info=>{last=observeRelease(info,installed,last);}});
        global.fetch=async()=>{throw Error('offline');};
        await assert.rejects(provider.getLatestVersion(),/offline/);
        global.fetch=async()=>Response.json(past);
        await assert.rejects(provider.getLatestVersion(),{code:'APPROVAL_EXPIRED'});
        assert(last.expired);
        assert(observeRelease(cached,installed,last,old).expired);
        global.fetch=async()=>Response.json(sign());
        await validate(file,await provider.getLatestVersion());
        assert(!last.expired);
        global.fetch=async()=>Response.json(past);
        await assert.rejects(provider.getLatestVersion(),{code:'STALE_RELEASE'});
    }
});

test('Dashboard en journal na offline gebruik, herstart, vernieuwing en replay', async t => {
    const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'journal-test-'));
    const original=global.fetch;
    t.after(()=>{global.fetch=original;fs.rmSync(dir,{recursive:true,force:true});});
    const journal=path.join(dir,'updates.json');
    fs.writeFileSync(journal,JSON.stringify({history:[{message:'Historie uit 1.2.0'}]}));
    const app={getPath:()=>dir,getVersion:()=>'1.2.90',version:'1.2.90',isPackaged:true,
        whenReady:async()=>{},userDataPath:dir,baseCachePath:dir,onQuit:()=>assert.fail('installatie')};
    const old=sign({version:app.version,issued:issued-365*day,expires:issued-335*day});
    let envelope=old, scheduled, manual=false, checks=0, snapshot;
    global.fetch=async (url,options)=>{
        if(url.startsWith('http://127.0.0.1:8001/internal/update-host')) {
            snapshot=JSON.parse(options.body);
            assert(url.endsWith('install=0'));
            return Response.json({idle:false,allowed:false,check:manual});
        }
        checks++;
        if(!envelope) throw Error('offline');
        return Response.json(envelope);
    };
    class TestUpdater extends NsisUpdater {
        constructor(options) {super(options,app);this.logger=null;}
        downloadUpdate() {assert.fail('Onverwachte download');}
    }
    const deps={
        'electron-updater':{NsisUpdater:TestUpdater},
        electron:{BrowserWindow:{getAllWindows:()=>[]}},
        './update-key.json':key.export({type:'spki',format:'der'}).toString('base64'),
        './release.cjs':require('../Updates/release.cjs')
    };
    // Run the real host in isolation. Only the desktop, clock tick and HTTP are simulated.
    const host={exports:{}};
    require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../Updates/updates.cjs'),'utf8'),{
        module:host,require:name=>deps[name] || require(name),fetch:global.fetch,AbortSignal,performance,
        process:{env:{}},console:{error:()=>{}},setTimeout:fn=>{scheduled=fn;}
    });
    async function check(restart=false) {
        manual=!restart;
        if(restart) await host.exports.start(app,'test',()=>{});
        else await scheduled();
        manual=false;
        for(let i=0;i<100;i++) {
            await new Promise(resolve=>setTimeout(resolve,10));
            await scheduled();
            if(!snapshot.busy) return JSON.parse(fs.readFileSync(journal));
        }
        assert.fail('Controle bleef actief');
    }
    const first=await check(true);
    assert(first.expired && first.last.expired && !first.available);
    assert.match(first.message,/verlopen/);
    assert.equal(first.history[1].message,'Historie uit 1.2.0');
    await scheduled();
    assert.equal(checks,1);
    assert.equal((await check(true)).history.length,2);
    envelope=null;
    assert.match((await check()).message,/Update gestopt/);
    envelope=sign({version:app.version});
    const current=await check();
    assert.equal(current.expired,false);
    assert.match(current.message,/Geen nieuwere versie/);
    envelope=old;
    const replay=await check(true);
    assert.match(replay.message,/geweigerd/);
    assert.deepEqual(replay.last,current.last);
    envelope={...old,payload:sign({version:'1.3.0'}).payload};
    const forged=await check();
    assert.match(forged.message,/ondertekening/);
    assert.deepEqual(forged.last,current.last);
});

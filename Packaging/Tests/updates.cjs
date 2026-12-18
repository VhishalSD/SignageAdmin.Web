const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {test} = require('node:test');
const {createRequire} = require('node:module');
const {SignedProvider, publicKey, product, verify} = require('../Updates/release.cjs');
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

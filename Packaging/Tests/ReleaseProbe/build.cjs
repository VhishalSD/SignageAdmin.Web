'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const stable=require('../../Updates/release.cjs');
const {runner,stage,temp,asset,name,product,manifest,base,tag}=require('./channel.cjs');
runner();
fs.mkdirSync(temp);

function build(version,publicKey) {
    const dir=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'sb-'));
    stage(dir,version);
    const fd=fs.openSync('results/build-'+version+'.log','wx');
    try {
        execFileSync(process.execPath,['Packaging/windows-x64.cjs'],{cwd:dir,timeout:15*60000,
            env:{...process.env,SIGNAGE_UPDATE_PUBLIC_KEY:publicKey},stdio:['ignore',fd,fd]});
    } finally { fs.closeSync(fd); }
    const builds=fs.readdirSync(path.join(dir,'bin')).filter(n=>n.startsWith('nsis-'));
    assert.equal(builds.length,1);
    const file=path.join(dir,'bin',builds[0],'bin','installer',name+'-Setup-'+version+'.exe');
    const copy=path.join(temp,version==='1.2.90'?'initial.exe':asset);
    fs.copyFileSync(file,copy,fs.constants.COPYFILE_EXCL);
    return {copy,provider:require(path.join(dir,'Packaging/Updates/release.cjs'))};
}

(async()=>{
    // Only the public key is handed to the native build processes.
    const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
    const spki=publicKey.export({format:'der',type:'spki'});
    const key=spki.toString('base64');
    const from=build('1.2.90',key);
    const to=build('1.2.91',key);
    const issued=Date.now();
    const update={version:'1.2.91',product,approved:true,issued,expires:issued+3600000,
        notes:'Tijdelijke Windows-proef '+tag,size:fs.statSync(to.copy).size,sha512:await stable.digest(to.copy)};
    const payload=Buffer.from(JSON.stringify(update));
    const envelope={payload:payload.toString('base64'),signature:crypto.sign(null,payload,privateKey).toString('base64')};
    for (const {provider} of [from,to]) assert.equal(provider.verify(envelope,publicKey).path,base+'/'+asset);
    // Even if the stable provider were given the test public key, its product filter must reject this manifest.
    assert.throws(()=>stable.verify(envelope,publicKey),/Goedkeuring/);
    fs.writeFileSync(path.join(temp,manifest),JSON.stringify(envelope),{flag:'wx'});
    fs.writeFileSync(path.join(temp,'public.txt'),key,{flag:'wx'});
    const report={tag,commit:process.env.GITHUB_SHA,initial:await stable.digest(from.copy),
        sha512:update.sha512,size:update.size,keyFingerprint:crypto.createHash('sha256').update(spki).digest('hex'),
        stableRejected:true};
    fs.writeFileSync('results/build.json',JSON.stringify(report,null,2));
    console.log(report);
})().catch(error=>{console.error(error);process.exitCode=1;});

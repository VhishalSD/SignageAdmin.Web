'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {GITHUB_RUN_ID:id, GITHUB_RUN_ATTEMPT:attempt} = process.env;
assert(/^\d+$/.test(id) && /^\d+$/.test(attempt));
const tag = 'signage-probe-'+id+'-'+attempt;
const name = 'Signage Proef';
const channel = 'nl.reliplan.signageproef.'+tag;
const product = channel+'/win-x64/test/v1';
const base = 'https://github.com/VhishalSD/SignageAdmin.Web/releases/download/'+tag;
const asset = 'TEST-ONLY-1.2.91.exe';
const manifest = 'test-update.json';
const temp = path.join(process.env.RUNNER_TEMP,tag);

function runner() {
    assert.equal(process.platform,'win32');
    assert.equal(process.arch,'x64');
    assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
    assert.equal(process.env.GITHUB_REPOSITORY,'VhishalSD/SignageAdmin.Web');
    assert.equal(process.env.GITHUB_REF,'refs/heads/migration/dotnet10-electron-core');
    assert(!process.env.GH_TOKEN && !process.env.GITHUB_TOKEN && !process.env.SIGNAGE_UPDATE_PUBLIC_KEY);
}

// Build from clean copies. The application never accepts a channel override at runtime.
function stage(dir,version) {
    assert(['1.2.90','1.2.91'].includes(version));
    for (const item of ['SignageAdmin.Web.csproj','Program.cs','packages.lock.json','appsettings.json',
        'appsettings.Development.json','Packaging','Models','Pages','Services','Properties','wwwroot','global.json']) {
        fs.cpSync(item,path.join(dir,item),{recursive:true,filter:f=>
            !['bin','obj','node_modules'].includes(path.basename(f)) &&
            !/^wwwroot[\\/](data|uploads)$/i.test(path.relative(process.cwd(),f))});
    }
    for (const folder of ['data','uploads']) assert(!fs.existsSync(path.join(dir,'wwwroot',folder)));
    function replace(file,from,to) {
        const location=path.join(dir,file);
        const source=fs.readFileSync(location,'utf8');
        assert(source.includes(from),file+' changed: '+from);
        fs.writeFileSync(location,source.replaceAll(from,()=>to));
    }
    const project='SignageAdmin.Web.csproj';
    replace(project,'<Version>1.2.0</Version>','<Version>'+version+'</Version>');
    for (const file of [project,'Properties/electron-builder.json'])
        replace(file,'nl.reliplan.signagebeheer',channel);
    for (const file of [project,'Properties/electron-builder.json','Services/StoragePaths.cs',
        'Services/UpgradeStore.cs','Packaging/Guard/Program.cs','Packaging/Guard/UpdateRunner.cs'])
        replace(file,'Signage Beheer',name);

    // Refuse the disposable package outside its originating hosted run, before any migration.
    const restriction = 'if (Environment.GetEnvironmentVariable("GITHUB_RUN_ID") != "'+id+
        '" || Environment.GetEnvironmentVariable("GITHUB_RUN_ATTEMPT") != "'+attempt+
        '" || Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted") '+
        'throw new InvalidOperationException("Alleen voor de tijdelijke updateproef.");\n';
    replace('Packaging/Guard/Program.cs','var local =',restriction+'var local =');
    replace('Program.cs','var webRootPath =',restriction+'var webRootPath =');
    const provider='Packaging/Updates/release.cjs';
    replace(provider,'nl.reliplan.signagebeheer/win-x64/stable/v1',product);
    replace(provider,"'Signage-Beheer-Setup-'","'TEST-ONLY-'");
    replace(provider,"'/download/v' + m.version + '/'","'/download/"+tag+"/'");
    replace(provider,'/latest/download/signage-update.json','/download/'+tag+'/'+manifest);
    const tests='Packaging/Tests/updates.cjs';
    replace(tests,'/latest/download/signage-update.json','/download/'+tag+'/'+manifest);
    replace(tests,'/download/v1.2.91/Signage-Beheer-Setup-1.2.91.exe','/download/'+tag+'/'+asset);
    // Only record the verified file digest and HTTP origin, never a signed redirect URL.
    replace(provider,'return verify(JSON.parse(Buffer.concat(chunks).toString(\'utf8\')), key);',`
    const info = verify(JSON.parse(Buffer.concat(chunks).toString('utf8')), key);
    if (process.versions.electron) {
        const host = new URL(res.url);
        if (host.protocol !== 'https:') throw Error('Onveilige verbinding');
        fs.appendFileSync(require('node:path').join(process.env.RUNNER_TEMP,'${tag}','verified.jsonl'),
            JSON.stringify({utc:Date.now(),version:require('electron').app.getVersion(),origin:host.origin,sha512:info.sha512})+'\\n');
    }
    return info;`);
}
module.exports={stage,runner,tag,name,product,base,asset,manifest,temp};

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const {once} = require('node:events');
const {asset, product, digest} = require('../../Updates/release.cjs');

// Only the test process holds the signing key. Never serialize it to a build or artifact.
module.exports = async function fixture(log, version) {
    const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
    assert(['1.2.1','1.2.91'].includes(version));
    const feed = {mode:'bad-signature', downloads:0, checks:0,
        key:publicKey.export({type:'spki',format:'der'}).toString('base64')};
    let file, size, payload, signature;
    feed.approve = async (installer, lifetime=3600000) => {
        file = installer;
        size = fs.statSync(file).size;
        const issued = Date.now();
        payload = Buffer.from(JSON.stringify({version,product,approved:true,issued,expires:issued+lifetime,
            size,sha512:await digest(file),notes:'Oefenversie <b>'+version+'</b> voor het testscherm'}));
        signature = crypto.sign(null,payload,privateKey);
    };
    const server = http.createServer((req,res)=>{
        if (!payload || req.method !== 'GET') return res.writeHead(400).end();
        if (req.url === '/latest/download/signage-update.json') {
            feed.checks++;
            if (feed.mode==='offline') return req.socket.destroy();
            if (feed.mode==='expired') {
                const old = JSON.parse(payload);
                old.issued -= 365 * 86400000;
                old.expires -= 365 * 86400000;
                const bytes = Buffer.from(JSON.stringify(old));
                return res.end(JSON.stringify({payload:bytes.toString('base64'),
                    signature:crypto.sign(null,bytes,privateKey).toString('base64')}));
            }
            const sig = Buffer.from(signature);
            if (feed.mode==='bad-signature') sig[0]^=1;
            log('manifest',{mode:feed.mode});
            res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
            return res.end(JSON.stringify({payload:payload.toString('base64'),signature:sig.toString('base64')}));
        }
        if (req.url !== '/download/v'+version+'/'+asset(version)) return res.writeHead(404).end();
        feed.downloads++;
        log('installer-download',{mode:feed.mode,size});
        res.writeHead(200,{'Content-Length':size,'Content-Type':'application/octet-stream','Cache-Control':'no-store'});
        const input = fs.createReadStream(file,{highWaterMark:1024*1024});
        res.on('close',()=>input.destroy());
        input.on('error',error=>res.destroy(error));
        let first = true;
        input.on('data',chunk=>{
            if(first && feed.mode==='bad-file') chunk[0]^=1;
            first=false;
            // Keep the transfer observable across several dashboard heartbeats.
            input.pause();
            res.write(chunk,()=>setTimeout(()=>input.resume(),Math.min(500,Math.ceil(14000*1024*1024/size))));
        });
        input.on('end',()=>res.end());
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    feed.url='http://127.0.0.1:'+server.address().port;
    feed.close=()=>{server.close();server.closeAllConnections();};
    return feed;
};

// Substitute only the release origin in a disposable build tree. No runtime override.
module.exports.stage = function stage(dir,version,origin) {
    const path = require('node:path');
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
    assert(['1.2.0','1.2.1','1.2.90','1.2.91'].includes(version));
    const baseline = version === '1.2.0';
    if (baseline) assert.equal(require('node:child_process').execFileSync('git',
        ['-C','baseline','rev-parse','HEAD'],{encoding:'utf8'}).trim(),'5e4019efd86ce19619a850e313f3dc7b21771590');
    for (const item of ['SignageAdmin.Web.csproj','Program.cs','packages.lock.json','appsettings.json',
        'appsettings.Development.json','Packaging','Models','Pages','Services','Properties','wwwroot','global.json']) {
        const src = baseline && item !== 'global.json' ? path.join('baseline',item) : item;
        fs.cpSync(src,path.join(dir,item),{recursive:true,filter:f=>
            !['bin','obj','node_modules'].includes(path.basename(f)) &&
            (item!=='wwwroot' || !/^(data|uploads)$/i.test(path.relative(src,f)))});
    }
    for (const folder of ['data','uploads']) assert(!fs.existsSync(path.join(dir,'wwwroot',folder)));
    function replace(relative,before,after) {
        const file=path.join(dir,relative);
        const source=fs.readFileSync(file,'utf8');
        assert(source.includes(before),relative);
        fs.writeFileSync(file,source.replaceAll(before,after));
    }
    if (!baseline) replace('SignageAdmin.Web.csproj','<Version>1.2.1</Version>','<Version>'+version+'</Version>');
    for (const file of ['Packaging/Updates/release.cjs','Packaging/Tests/updates.cjs'])
        replace(file,'https://github.com/VhishalSD/SignageAdmin.Web/releases',origin);
}

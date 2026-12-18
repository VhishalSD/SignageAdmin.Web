// Offline only. The private key stays in the external signing tool.
const fs = require('node:fs');
const { product, asset, digest, verify, publicKey } = require('./Updates/release.cjs');
const [command, version, file, notes] = process.argv.slice(2);
(async () => {
    if (command === 'prepare') {
        const issued = Date.now();
        const manifest = { product, version, approved:true, issued, expires:issued + 30 * 86400000,
            notes:fs.readFileSync(notes, 'utf8'), size:fs.statSync(file).size, sha512:await digest(file) };
        console.log('GitHub asset:', asset(version));
        fs.writeFileSync('approval.json', JSON.stringify(manifest), {flag:'wx'});
    } else if (command === 'seal') {
        const envelope = {payload:fs.readFileSync('approval.json').toString('base64'),
            signature:fs.readFileSync('approval.sig').toString('base64')};
        const info = verify(envelope, publicKey(process.env.SIGNAGE_UPDATE_PUBLIC_KEY));
        if (info.version !== version || info.sha512 !== await digest(file) ||
            info.files[0].size !== fs.statSync(file).size) throw Error('Installer komt niet overeen');
        fs.writeFileSync('signage-update.json', JSON.stringify(envelope), {flag:'wx'});
    } else throw Error('Gebruik prepare <versie> <exe> <tekstbestand> of seal <versie> <exe>');
})().catch(error => { console.error(error.message); process.exitCode = 1; });

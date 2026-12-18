const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

module.exports = function verify(root, resources) {
    const asar = createRequire(path.join(root, 'package.json'))('@electron/asar');
    const archive = path.join(resources, 'app.asar');
    const files = asar.listPackage(archive).map(file => file.replaceAll('\\', '/'));
    for (const file of ['node_modules/electron-host-hook/index.js', 'node_modules/image-size/dist/cjs/fromFile.js']) {
        assert(files.includes('/' + file), file);
    }
    for (const file of ['custom_main.js', 'updates.cjs', 'release.cjs'])
        assert(asar.extractFile(archive, file).equals(fs.readFileSync(path.join(__dirname, 'Updates', file))));
    assert.equal(JSON.parse(asar.extractFile(archive, 'update-key.json')), process.env.SIGNAGE_UPDATE_PUBLIC_KEY || '');
    assert(fs.existsSync(path.join(resources, 'app-update.yml')));
    const lock = JSON.parse(fs.readFileSync(path.join(__dirname, 'host.lock')));
    for (const name of ['image-size', 'semver', 'electron-updater']) {
        const key = 'node_modules/' + name;
        const pkg = JSON.parse(asar.extractFile(archive, path.join(key, 'package.json')));
        assert.equal(pkg.version, lock.packages[key].version);
        console.log(name, pkg.version);
    }
    assert(!files.some(file => /\/node_modules\/(electron-builder|app-builder-lib|tar|glob|eslint|typescript)\//.test(file)));
    for (const item of ['SignageAdmin.Web.development-root', 'wwwroot/data', 'wwwroot/uploads']) {
        assert(!fs.existsSync(path.join(resources, 'bin', item)), item);
    }
    assert(fs.existsSync(path.join(resources, 'bin', 'wwwroot/preview/index.html')));
    if (process.platform === 'win32') {
        const embedded = fs.readFileSync(path.join(resources, 'bin', 'SignageGuard.exe'));
        assert(embedded.equals(fs.readFileSync(path.join(root, 'guard', 'SignageGuard.exe'))));
    }
};

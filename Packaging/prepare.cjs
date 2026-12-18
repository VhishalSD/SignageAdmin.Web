const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, execSync } = require('node:child_process');
const [mode, directory, builderVersion] = process.argv.slice(2);
const tools = mode === 'tools';
const production = mode === 'app';
if (!['dev', 'tools', 'app'].includes(mode)) throw Error('Unknown install mode');
process.chdir(directory);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

if (tools) {
    // Separate build root. Only app/ and bin/ are distributed.
    pkg.devDependencies = { 'electron-builder': builderVersion };
    pkg.overrides = {
        'semver@7': '7.8.6',
        tar: '8.1.9',
        'minimatch@>=9': '11.0.15',
        glob: '15.0.7',
        '@electron/asar': '4.3.4'
    };
} else {
    // ElectronNET.Core 0.7.0 emits the callback API removed in image-size 2.
    const original = fs.readFileSync('main.js', 'utf8').replaceAll('\r\n', '\n');
    const before = `    imageSize(imageFile, (error, dimensions) => {
        if (error) {
            console.error(\`load splashscreen error:\`, error);
            throw new Error(error.message);
        }

        startWindow(dimensions.width, dimensions.height);
    });`;
    const after = `    imageSizeFromFile(imageFile).then(
        ({ width, height }) => startWindow(width, height),
        error => {
            console.error('Cannot read splash image', error);
            startWindow(800, 600);
        }
    );`;
    const updated = original.replace(before, after).replace(
        "const { imageSize } = require('image-size');",
        "const { imageSizeFromFile } = require('image-size/fromFile');");
    if (!updated.includes(after) || !updated.includes("require('image-size/fromFile')") ||
        !['^1.2.1', '2.4.0'].includes(pkg.dependencies['image-size'])) {
        throw Error('Review changed ElectronNET.Core host before updating image-size');
    }
    fs.writeFileSync('main.js', updated);
    pkg.dependencies['image-size'] = '2.4.0';
    pkg.overrides = { 'semver@7': '7.8.6' };
}
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2));
fs.copyFileSync(path.join(__dirname, tools ? 'tools.lock' : 'host.lock'), 'package-lock.json');
function npm(...args) {
    // npm.cmd needs a shell on Windows. Only fixed arguments from this file are used.
    execSync(['npm', ...args].join(' '), { stdio: 'inherit' });
}
const selection = production ? ['--omit=dev'] : ['--include=dev'];
npm('ci', ...selection);
npm('ls', ...selection, '--depth=0');
npm('audit', ...selection, '--audit-level=low');
if (!tools) {
    execFileSync(process.execPath, [path.join(__dirname, 'check-host.cjs'), process.cwd()], { stdio: 'inherit' });
}
if (mode === 'dev') {
    execFileSync(process.execPath, ['node_modules/electron/install.js'], { stdio: 'inherit' });
}
if (tools && process.platform === 'win32') require('./guard.cjs')();

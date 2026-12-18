// Exercise the generated splash function without opening a native window.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const main = path.resolve(process.argv[2], 'main.js');
const source = fs.readFileSync(main, 'utf8');
const read = createRequire(main)('image-size/fromFile').imageSizeFromFile;
const start = source.slice(source.indexOf('function startSplashScreen()'),
    source.indexOf('function startSocketApiBridge('));

async function test(imageFile, expected, failure) {
    let errors = 0;
    const window = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Splash timeout')), 3000);
        vm.runInNewContext(start + '\nstartSplashScreen()', {
            path, currentPath: path.join(__dirname, '../Properties'),
            manifestJsonFile: { splashscreen: { imageFile } },
            imageSizeFromFile: read,
            console: { error() { errors++; } },
            app: { once() {} },
            BrowserWindow: class {
                constructor({ width, height }) {
                    clearTimeout(timer);
                    resolve([width, height]);
                }
                setIgnoreMouseEvents() {}
                loadURL() {}
                once() {}
            }
        });
    });
    assert.deepEqual(window, expected);
    assert.equal(errors, failure ? 1 : 0);
    console.log(imageFile, window);
}

(async () => {
    const png = fs.readFileSync(path.join(__dirname, '../Properties/TrayIcon.png'));
    await test('TrayIcon.png', [png.readUInt32BE(16), png.readUInt32BE(20)], false);
    await test('electron-builder.json', [800, 600], true);
    await test('missing-image.png', [800, 600], true);
})();

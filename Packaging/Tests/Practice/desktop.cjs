const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { _electron } = require('playwright-core');
const { sleep, log, url, browser, watch, run } = require('./common.cjs');
const exe = process.env.EXE;
const cwd = path.dirname(exe);
async function until(test, name, seconds = 40) {
    for (let i=0; i<seconds*2; i++) {
        if (await test()) return;
        await sleep(500);
    }
    throw Error('Timeout: ' + name);
}
const status = async () => {
    try { return (await (await fetch(url + '/api/admin/status', {signal: AbortSignal.timeout(2000)})).json()).isActive; }
    catch { return null; }
};
function processes() {
    return JSON.parse(execFileSync('powershell.exe', ['-NoProfile','-Command',
        "ConvertTo-Json -Compress -InputObject @(Get-Process 'Signage Beheer','SignageAdmin.Web' -ErrorAction SilentlyContinue | Select-Object ProcessName,Id)"], {encoding:'utf8'}));
}
run(async () => {
    const chrome = await browser();
    let app;
    try {
        app = await _electron.launch({ executablePath:exe, cwd, timeout:60000 });
        // Observe the actual menu set by ElectronNET, forwarding the original call unchanged.
        await app.evaluate(({Tray}) => {
            const original = Tray.prototype.setContextMenu;
            Tray.prototype.setContextMenu = function(menu) {
                const value = original.call(this,menu);
                globalThis.observedTray = { tray:this, menu };
                Tray.prototype.setContextMenu = original;
                return value;
            };
        });
        const main = await app.firstWindow({timeout:60000});
        watch(main,'desktop');
        await main.getByText('TEST PAND', {exact:false}).first().waitFor({timeout:40000});
        await until(async () => await status() === true,'active admin');
        const menu = await app.evaluate(() => {
            const captured = globalThis.observedTray;
            if (!captured || captured.tray !== globalThis.$tray.value || captured.tray.isDestroyed()) return [];
            return captured.menu.items.map(i => i.label);
        });
        log('tray', { menu });
        const open = 'Beheer openen', exit = 'Afsluiten (stopt ook de player)';
        assert(menu.includes(open) && menu.includes(exit));
        const click = label => app.evaluate((_, label) => {
            const item = globalThis.observedTray.menu.items.find(i => i.label === label);
            if (!item.enabled || !item.visible) throw Error('Disabled tray item');
            item.click();
        },label);
        const backend = () => processes().filter(p => p.ProcessName === 'SignageAdmin.Web').map(p => p.Id);
        const before = backend();
        assert.equal(before.length,1);
        for (let n=0; n<3; n++) {
            const duplicate = spawn(exe, [], {cwd, stdio:'ignore'});
            await until(() => duplicate.exitCode !== null, 'second instance exits', 15);
            assert.equal(duplicate.exitCode,0);
            assert.deepEqual(backend(),before);
            assert.equal(app.windows().length,1);
            assert.equal(await status(),true);
            log('single-instance', { pid:app.process().pid, secondary:duplicate.pid, backend:before });
        }
        const screen = await chrome.newPage();
        const preview = await chrome.newPage();
        watch(screen,'public'); watch(preview,'preview');
        await screen.goto(url + '/Live',{waitUntil:'domcontentloaded'});
        await preview.goto(url + '/Beheervoorbeeld',{waitUntil:'domcontentloaded'});
        const publicFrame = screen.frameLocator('#previewFrame');
        const adminFrame = preview.frameLocator('#previewFrame');
        const maintenance = publicFrame.locator('#tpl-maintenance');
        await maintenance.waitFor({state:'visible'});
        for (const id of ['reliplan','hypotheek','vrije-slide']) {
            await adminFrame.locator('#tpl-' + id).waitFor({ state:'visible', timeout:25000 });
            assert(await maintenance.isVisible());
            assert(!await adminFrame.locator('#tpl-maintenance').isVisible());
            log('maintenance-and-preview', {id});
        }
        await screen.screenshot({path:'results/maintenance.png'});
        await preview.screenshot({path:'results/preview.png'});
        // Exercise the alternate player URL directly, with the same active admin session.
        const slash = await chrome.newPage();
        watch(slash, 'preview-slash');
        let statusRequests = 0;
        slash.on('request', request => {
            if (new URL(request.url()).pathname === '/api/admin/status') statusRequests++;
        });
        const player = url + '/Beheervoorbeeld/speler/';
        const response = await slash.goto(player, {waitUntil:'domcontentloaded'});
        assert.equal(response.status(), 200);
        assert.equal(slash.url(), player);
        for (const id of ['reliplan','hypotheek','vrije-slide']) {
            await slash.locator('#tpl-' + id).waitFor({state:'visible', timeout:25000});
            assert.equal(await status(), true);
            assert(await maintenance.isVisible());
            assert(!await slash.locator('#tpl-maintenance').isVisible());
            assert.equal(statusRequests, 0, 'Preview must not poll the maintenance endpoint');
            log('maintenance-and-preview-slash', {id, statusRequests});
        }
        await slash.close();
        await preview.close();
        await main.close();
        await until(async () => app.windows().length === 0 && await status() === false,'tray only');
        await maintenance.waitFor({state:'hidden'});
        await publicFrame.locator('#tpl-reliplan').waitFor({state:'visible'});
        assert.deepEqual(backend(),before);
        await click(open);
        await until(async () => app.windows().length === 1 && await status() === true,'tray reopen');
        await maintenance.waitFor({state:'visible'});
        log('reopened-from-tray');
        const originalProcess = app.process();
        await click(exit);
        await until(() => originalProcess.exitCode !== null,'tray quit');
        await until(async () => processes().length === 0 && await status() === null,'all processes closed');
        assert.equal(originalProcess.exitCode,0);
        log('full-exit');
        app = null;
        return { menu, duplicateAttempts:3, exitCode:0 };
    } finally {
        if (app) await app.close().catch(() => {});
        await chrome.close();
    }
});

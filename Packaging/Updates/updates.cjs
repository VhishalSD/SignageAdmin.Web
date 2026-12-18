'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {SignedProvider, publicKey, digest, latest} = require('./release.cjs');

async function validate(file, info) {
    if (info.expires <= Date.now() || fs.statSync(file).size !== info.files[0].size ||
        await digest(file) !== info.sha512) throw Error('Bestandscontrole mislukt');
}

function outsideHours(now) { return now.getHours() >= 2 && now.getHours() < 5; }

async function supervise(app, pending, reserve, mark) {
    const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'signage-update-'));
    const helper = path.join(dir, 'SignageGuard.exe');
    const original = path.join(process.resourcesPath, 'bin', 'SignageGuard.exe');
    fs.copyFileSync(original, helper, fs.constants.COPYFILE_EXCL);
    if (await digest(helper) !== await digest(original)) throw Error('SignageGuard gewijzigd');
    const child = spawn(helper, ['supervise', String(process.pid), pending.file, pending.info.sha512],
        {cwd:dir, windowsHide:true, detached:true, stdio:['pipe','pipe','ignore']});
    child.stdin.on('error', error => console.error(error));
    let committed = false;
    try {
        const signal = AbortSignal.timeout(30000);
        const lines = createInterface({input:child.stdout});
        const ready = await Promise.race([
            once(lines, 'line', {signal}).then(([line]) => line),
            once(child, 'exit', {signal}).then(() => 'STOP')
        ]);
        if (ready !== 'READY') throw Error('Installatie geblokkeerd');
        if (!await reserve()) return false;
        mark();
        await new Promise((resolve, reject) => child.stdin.write('INSTALL\n', err => err ? reject(err) : resolve()));
        committed = true;
        child.stdin.end();
        child.stdout.destroy();
        child.unref();
        app.quit();
        return true;
    } finally {
        if (!committed) {
            child.stdin.end();
            const cleanup = () => fs.rm(dir, {recursive:true, force:true, maxRetries:3}, () => {});
            if (child.exitCode !== null) cleanup();
            else child.once('close', cleanup);
        }
    }
}

function restartConfirmed(target, version, result) {
    return target === version && result === '0';
}

async function start(app, secret, trace) {
    const {NsisUpdater} = require('electron-updater');
    const {BrowserWindow} = require('electron');
    const keyData = require('./update-key.json');
    const key = keyData && publicKey(keyData);
    const journal = path.join(app.getPath('userData'), 'updates.json');
    const version = app.getVersion();
    const previous = fs.existsSync(journal) ? JSON.parse(fs.readFileSync(journal, 'utf8')) : {};
    const state = {enabled:!!key, message:key ? 'Controle gepland' : 'Geen publieke updatesleutel in deze installatie.',
        history:previous.history || [], pending:previous.pending, blocked:previous.blocked, progress:0};
    function record(message) {
        state.message = message;
        state.history = [{time:new Date().toISOString(), message}, ...state.history].slice(0, 40);
        fs.writeFileSync(journal + '.tmp', JSON.stringify(state), {flush:true});
        fs.renameSync(journal + '.tmp', journal);
    }
    const updater = new NsisUpdater({provider:'custom', updateProvider:SignedProvider, key});
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    updater.disableDifferentialDownload = true;
    updater.on('error', error => console.error('Updatefout', error.message));
    updater.on('download-progress', event => { state.progress = Math.min(100, Math.round(event.percent)); });

    async function exchange(install = false) {
        const response = await fetch('http://127.0.0.1:8001/internal/update-host?install=' + Number(install), {
            method:'POST', redirect:'error', signal:AbortSignal.timeout(4000),
            headers:{'Content-Type':'application/json','X-Signage-Session':secret}, body:JSON.stringify({...state, busy})
        });
        if (!response.ok) throw Error('Geen verbinding met beheer');
        return response.json();
    }

    let pending, busy = false, next = 0, idleSince, stopping = false;
    async function check() {
        pending = null;
        state.available = state.notes = null;
        state.progress = 0;
        state.message = 'Controleren op updates…';
        state.checked = new Date().toISOString();
        const result = await updater.checkForUpdates();
        if (!result) throw Error('Updater niet beschikbaar');
        const info = result.updateInfo;
        state.notes = info.releaseNotes;
        if (!result.isUpdateAvailable) return record('Geen nieuwere versie beschikbaar.');
        state.available = info.version;
        if (state.blocked === info.version) return record('Installatie van ' + info.version + ' geblokkeerd na een fout. Controleer het herstelplan.');
        state.message = 'Update downloaden…';
        const [file] = await updater.downloadUpdate();
        await validate(file, info);
        pending = {file, info};
        state.progress = 100;
        record('Versie ' + info.version + ' geverifieerd. Wacht op installatievenster zonder beheer.');
    }
    async function install() {
        const {file, info} = pending;
        // Reconfirm approval immediately before shutdown, even for cached downloads.
        const current = await latest(key);
        if (current.version !== info.version || current.sha512 !== info.sha512) throw Error('Goedkeuring veranderd');
        await validate(file, current);
        stopping = await supervise(app, pending, async () => {
            if (BrowserWindow.getAllWindows().length || current.expires <= Date.now()) return false;
            return (await exchange(true)).allowed && !BrowserWindow.getAllWindows().length;
        }, () => {
            state.pending = info.version;
            record('Installatie gestart voor ' + info.version);
        });
    }

    let connected = false;
    async function tick() {
        if (stopping) return;
        try {
            const status = await exchange();
            if (!connected) {
                trace('connected');
                connected = true;
            }
            if (state.pending && !busy && !stopping) {
                const target = state.pending;
                state.pending = null;
                if (restartConfirmed(target, version, process.env.SIGNAGE_SETUP_RESULT)) {
                    state.blocked = null;
                    record('Versie ' + target + ' geïnstalleerd en opnieuw gestart.');
                } else {
                    state.blocked = target;
                    record('Installatie ' + target + ' niet bevestigd. Controleer de back-up en herstelprocedure.');
                }
            }
            if (stopping) return;
            if (!status.idle || BrowserWindow.getAllWindows().length) idleSince = null;
            else idleSince ??= performance.now();
            if (!key || busy) return;
            let action;
            if (status.check || Date.now() >= next) {
                next = Date.now() + 6 * 3600000;
                action = check;
            } else if (pending && idleSince && performance.now() - idleSince >= 60000 && outsideHours(new Date())) {
                action = install;
            }
            if (action) {
                busy = true;
                action().catch(error => {
                    console.error('Update gestopt', error.message);
                    pending = null;
                    next = Date.now() + 3600000;
                    record(error.message === 'GitHub Releases HTTP 404'
                        ? 'Geen openbaar updatemanifest gevonden. Nieuwe controle over een uur.'
                        : 'Update gestopt. Controleer verbinding, ondertekening en installer. Nieuwe controle over een uur.');
                }).finally(() => { busy = false; }).catch(console.error);
            }
        } catch (error) {
            idleSince = null;
            if (!connected) trace('connection-error ' + (error.cause?.code || error.name));
            console.error('Updatekanaal', error.message);
        } finally {
            if (!stopping) setTimeout(tick, 3000);
        }
    }
    trace('connecting');
    await tick();
}
module.exports = {start, validate, outsideHours, restartConfirmed};

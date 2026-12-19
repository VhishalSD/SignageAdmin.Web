'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {SignedProvider, publicKey, digest, latest, observeRelease, requireApproval, compareVersion} = require('./release.cjs');

async function validate(file, info) {
    requireApproval(info);
    if (fs.statSync(file).size !== info.files[0].size ||
        await digest(file) !== info.sha512) throw Error('Bestandscontrole mislukt');
    requireApproval(info);
}

function outsideHours(now) { return now.getHours() >= 2 && now.getHours() < 5; }

async function supervise(app, pending, reserve, mark) {
    const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'signage-update-'));
    const helper = path.join(dir, 'SignageGuard.exe');
    const original = path.join(process.resourcesPath, 'bin', 'SignageGuard.exe');
    fs.copyFileSync(original, helper, fs.constants.COPYFILE_EXCL);
    if (await digest(helper) !== await digest(original)) throw Error('SignageGuard gewijzigd');
    const child = spawn(helper, ['supervise', String(process.pid), pending.file, pending.info.sha512,
        String(pending.info.issued), String(pending.info.expires)],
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
        requireApproval(pending.info);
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
        last:previous.last, history:previous.history || [], pending:previous.pending, blocked:previous.blocked, progress:0};
    function save(snapshot = state) {
        fs.writeFileSync(journal + '.tmp', JSON.stringify(snapshot), {flush:true});
        fs.renameSync(journal + '.tmp', journal);
    }
    function record(message) {
        state.message = message;
        if (state.expired && state.history[0]?.message === message) return;
        state.history = [{time:new Date().toISOString(), message}, ...state.history].slice(0, 40);
        save();
    }
    function observe(info) {
        const last = observeRelease(info, version, state.last);
        if (last !== state.last) {
            save({...state, last});
            state.last = last;
        }
        if (last.expired) throw Object.assign(Error('Goedkeuring verlopen'), {code:'APPROVAL_EXPIRED'});
    }
    function expired() {
        pending = null;
        state.available = state.notes = null;
        state.progress = 0;
        state.expired = true;
        next = Date.now() + 6 * 3600000;
        if (!state.last.expired) {
            const last = {...state.last, expired:true};
            save({...state, last});
            state.last = last;
        }
        record('Goedkeuring voor versie ' + state.last.version + ' verlopen. We kunnen nog niet bevestigen ' +
            'of er een nieuwere versie is. Over zes uur controleren we opnieuw.');
    }
    const updater = new NsisUpdater({provider:'custom', updateProvider:SignedProvider, key, observe});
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
        state.expired = false;
        state.message = 'Controleren op updates…';
        state.checked = new Date().toISOString();
        // Handle ordinary expiry before electron-updater can turn it into an error event.
        // Supply exactly the verified response for this check, with no second HTTP race.
        const approved = await latest(key, observe);
        class CheckedProvider extends SignedProvider {
            async getLatestVersion() { return requireApproval(approved); }
        }
        updater.setFeedURL({provider:'custom', updateProvider:CheckedProvider, key});
        const result = await updater.checkForUpdates();
        if (!result) throw Error('Updater niet beschikbaar');
        const info = result.updateInfo;
        requireApproval(info);
        state.notes = info.releaseNotes;
        if (!result.isUpdateAvailable) return record('Geen nieuwere versie beschikbaar.');
        if (compareVersion(info.version, version) <= 0) throw Error('Geen upgrade');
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
        const current = await latest(key, observe);
        if (current.version !== info.version || current.sha512 !== info.sha512) throw Error('Goedkeuring veranderd');
        await validate(file, current);
        stopping = await supervise(app, {file, info:current}, async () => {
            requireApproval(current);
            if (BrowserWindow.getAllWindows().length) return false;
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
                if (process.env.SIGNAGE_SETUP_RESULT === 'approval-expired' && state.last?.version === target) {
                    expired();
                    next = 0;
                } else if (restartConfirmed(target, version, process.env.SIGNAGE_SETUP_RESULT)) {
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
            if (state.last && !state.last.expired && Date.now() >= state.last.expires) {
                expired();
                // Still check online immediately after sleep or a long offline period.
                next = 0;
            }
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
                    if (error.code === 'APPROVAL_EXPIRED' && state.last) return expired();
                    console.error('Update gestopt', error.message);
                    pending = null;
                    next = Date.now() + 3600000;
                    if (state.last?.expired) state.expired = true;
                    if (error.code === 'STALE_RELEASE') return record('Update gestopt. Oudere of afwijkende versie geweigerd. Neem contact op met de beheerder.');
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

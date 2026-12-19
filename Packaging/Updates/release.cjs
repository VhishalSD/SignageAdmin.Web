'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const releases = 'https://github.com/VhishalSD/SignageAdmin.Web/releases';
const product = 'nl.reliplan.signagebeheer/win-x64/stable/v1';

function publicKey(base64) {
    const der = Buffer.from(base64, 'base64');
    const key = crypto.createPublicKey({key: der, format: 'der', type: 'spki'});
    if (key.asymmetricKeyType !== 'ed25519' || !key.export({format:'der', type:'spki'}).equals(der))
        throw Error('Ongeldige publieke updatesleutel');
    return key;
}

function asset(version) {
    if (typeof version !== 'string' || !/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(version))
        throw Error('Ongeldige stabiele versie');
    return 'Signage-Beheer-Setup-' + version + '.exe';
}

function authenticate(envelope, key) {
    const bytes = Buffer.from(envelope.payload, 'base64');
    if (!crypto.verify(null, bytes, key, Buffer.from(envelope.signature, 'base64')))
        throw Error('De updatehandtekening is ongeldig.');
    const m = JSON.parse(bytes.toString('utf8'));
    const name = asset(m.version);
    if (m.product !== product || m.approved !== true || typeof m.notes !== 'string' ||
        m.notes.length > 4000 || !Number.isSafeInteger(m.size) || m.size < 1 ||
        typeof m.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(m.sha512) ||
        !Number.isSafeInteger(m.issued) || !Number.isSafeInteger(m.expires) ||
        m.issued < 0 || m.expires <= m.issued || m.expires > 8640000000000000 || m.expires - m.issued > 90 * 86400000)
        throw Error('Goedkeuring ontbreekt of is ongeldig.');
    const url = releases + '/download/v' + m.version + '/' + name;
    return {version:m.version, releaseNotes:m.notes, releaseDate:new Date(m.issued).toISOString(),
        issued:m.issued, expires:m.expires, fingerprint:crypto.createHash('sha256').update(bytes).digest('hex'),
        files:[{url, size:m.size, sha512:m.sha512}], path:url, sha512:m.sha512};
}

function requireApproval(info, now = Date.now()) {
    if (!(info.issued <= now && now < info.expires)) {
        const error = Error('Installatiegoedkeuring buiten de geldigheidsperiode.');
        if (now >= info.expires) error.code = 'APPROVAL_EXPIRED';
        throw error;
    }
    return info;
}

// Strict by default, including the offline signing tool and standalone provider.
function verify(envelope, key, now = Date.now()) {
    return requireApproval(authenticate(envelope, key), now);
}

function compareVersion(a, b) {
    asset(a);
    asset(b);
    const right = b.split('.').map(Number);
    const left = a.split('.').map(Number);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

// Persist only authenticated high-water marks. A renewal must bind the same binary.
function observeRelease(info, installed, last, now = Date.now()) {
    if (now < info.issued) throw Error('Controleer de systeemklok.');
    if (compareVersion(info.version, installed) < 0 || (last && (
        compareVersion(info.version, last.version) < 0 ||
        info.issued < last.issued ||
        (info.issued === last.issued && info.fingerprint !== last.fingerprint) ||
        (info.version === last.version && info.sha512 !== last.sha512)))) {
        throw Object.assign(Error('Achterhaalde of tegenstrijdige updategegevens.'), {code:'STALE_RELEASE'});
    }
    const expired = now >= info.expires || (last?.fingerprint === info.fingerprint && last.expired === true);
    if (last?.fingerprint === info.fingerprint && last.expired === expired) return last;
    const {version, issued, expires, fingerprint, sha512} = info;
    return {version, issued, expires, fingerprint, sha512, expired};
}

async function digest(file) {
    const hash = crypto.createHash('sha512');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('base64');
}

async function latest(key, observe) {
    const res = await fetch(releases + '/latest/download/signage-update.json',
        {signal:AbortSignal.timeout(30000), cache:'no-store'});
    if (!res.ok) throw Error('GitHub Releases HTTP ' + res.status);
    const chunks = [];
    let length = 0;
    for await (const chunk of res.body) {
        if ((length += chunk.length) > 32768) throw Error('Te groot manifest');
        chunks.push(chunk);
    }
    const info = authenticate(JSON.parse(Buffer.concat(chunks).toString('utf8')), key);
    if (observe) observe(info);
    return requireApproval(info);
}

class SignedProvider {
    constructor(options) { this.key = options.key; this.observe = options.observe; }
    setRequestHeaders() {} // Public assets only. Never forward credentials or staging IDs.
    getLatestVersion() { return latest(this.key, this.observe); }
    resolveFiles(info) { return info.files.map(file => ({url:new URL(file.url), info:file})); }
}
module.exports = {product, publicKey, asset, authenticate, requireApproval, observeRelease, compareVersion, verify, digest, latest, SignedProvider};

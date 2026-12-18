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

function verify(envelope, key, now = Date.now()) {
    const bytes = Buffer.from(envelope.payload, 'base64');
    if (!crypto.verify(null, bytes, key, Buffer.from(envelope.signature, 'base64')))
        throw Error('De updatehandtekening is ongeldig.');
    const m = JSON.parse(bytes.toString('utf8'));
    const name = asset(m.version);
    if (m.product !== product || m.approved !== true || typeof m.notes !== 'string' ||
        m.notes.length > 4000 || !Number.isSafeInteger(m.size) || m.size < 1 ||
        typeof m.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(m.sha512) ||
        !Number.isSafeInteger(m.issued) || !Number.isSafeInteger(m.expires) ||
        now < m.issued || now >= m.expires || m.expires - m.issued > 90 * 86400000)
        throw Error('Goedkeuring ontbreekt, is ongeldig of verlopen.');
    const url = releases + '/download/v' + m.version + '/' + name;
    return {version:m.version, releaseNotes:m.notes, releaseDate:new Date(m.issued).toISOString(),
        expires:m.expires, files:[{url, size:m.size, sha512:m.sha512}], path:url, sha512:m.sha512};
}

async function digest(file) {
    const hash = crypto.createHash('sha512');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('base64');
}

async function latest(key) {
    const res = await fetch(releases + '/latest/download/signage-update.json',
        {signal:AbortSignal.timeout(30000), cache:'no-store'});
    if (!res.ok) throw Error('GitHub Releases HTTP ' + res.status);
    const chunks = [];
    let length = 0;
    for await (const chunk of res.body) {
        if ((length += chunk.length) > 32768) throw Error('Te groot manifest');
        chunks.push(chunk);
    }
    return verify(JSON.parse(Buffer.concat(chunks).toString('utf8')), key);
}

class SignedProvider {
    constructor(options) { this.key = options.key; }
    setRequestHeaders() {} // Public assets only. Never forward credentials or staging IDs.
    getLatestVersion() { return latest(this.key); }
    resolveFiles(info) { return info.files.map(file => ({url:new URL(file.url), info:file})); }
}
module.exports = {product, publicKey, asset, verify, digest, latest, SignedProvider};

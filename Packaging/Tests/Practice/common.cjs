const fs = require('node:fs');
const { chromium } = require('playwright-core');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const url = 'http://localhost:8001';
const errors = [];
function log(event, fields = {}) {
    const row = { utc: new Date().toISOString(), event, ...fields };
    fs.appendFileSync('results/events.jsonl', JSON.stringify(row) + '\n');
    if (event !== 'slide') console.log(row);
}
function watch(page, name) {
    for (const type of ['pageerror', 'crash']) page.on(type, error => {
        errors.push(type);
        log(type, { name, message: error?.message });
    });
    page.on('console', msg => {
        if (msg.type() === 'error') log('console-error', { name, message: msg.text().replace(/https?:\/\/[^\s]+/g, '[URL]') });
    });
}
async function browser() {
    return chromium.launch({ channel: 'chrome', headless: true,
        args: ['--disable-background-timer-throttling','--disable-renderer-backgrounding'] });
}
async function run(test) {
    let result;
    log('start', { source: process.env.SOURCE_RUN, installer: process.env.INSTALLER_SHA256, commit: process.env.GITHUB_SHA });
    try {
        result = await test();
        if (errors.length) throw Error(errors.join(', '));
        log('passed', result);
    } catch (e) {
        log('failed', { error: e.stack });
        process.exitCode = 1;
    } finally {
        fs.writeFileSync('results/summary.json', JSON.stringify({ passed: !process.exitCode, errors, result }, null, 2));
    }
}
module.exports = { fs, sleep, log, url, browser, watch, errors, run };

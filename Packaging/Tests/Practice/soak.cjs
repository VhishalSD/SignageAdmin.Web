const assert = require('node:assert/strict');
const { fs, sleep, log, url, browser, watch, errors, run } = require('./common.cjs');
const minute = 60_000;
const period = 30 * minute;
const duration = 120 * minute;
const rates = req => new URL(req.url()).hostname === 'adviesmodules.nl' && req.url().includes('/images/rentes/');
run(async () => {
    const chrome = await browser();
    const context = await chrome.newContext({ viewport: { width: 900, height: 1600 } });
    const page = await context.newPage();
    watch(page, 'public');
    const requests = [];
    let offline = false, started, restored = false, reconnected = false;
    const elapsed = () => Math.round(performance.now() - started);
    page.on('request', req => {
        if (rates(req)) {
            const v = new URL(req.url()).searchParams.get('v');
            requests.push({ req, v, t: elapsed(), offline });
            log('rate-request', { v, elapsed: elapsed(), offline });
        }
    });
    page.on('requestfailed', req => {
        if (rates(req)) {
            const row = requests.find(r => r.req === req);
            if (row) row.failed = true;
        }
        log('request-failed', { path: new URL(req.url()).pathname.split('/').pop()?.slice(-12), offline, error: req.failure()?.errorText });
    });
    page.on('response', res => {
        const path = new URL(res.url()).pathname;
        if (restored && path === '/data/slides.json' && res.ok()) reconnected = true;
        if (rates(res.request())) {
            const row = requests.find(r => r.req === res.request());
            if (row) row.status = res.status();
            log('rate-response', { status:res.status(), elapsed:elapsed() });
        } else if (res.status() >= 400) log('http-error', { host: new URL(res.url()).hostname, status:res.status() });
    });
    try {
        started = performance.now();
        await page.goto(url + '/Live', { waitUntil: 'domcontentloaded' });
        const frame = page.frameLocator('#previewFrame');
        await frame.locator('#tpl-reliplan').waitFor({ state: 'visible', timeout: 60_000 });
        const player = page.frames().find(f => f.url().includes('/preview/index.html'));
        const snapshot = () => player.evaluate(() => {
            const img = document.getElementById('hyp-rente-image');
            return { age:performance.now(), interval:window.MORTGAGE_RATES_REFRESH_INTERVAL,
                active:window.slideshowTimer !== null, index:window.currentIndex,
                visible:[...document.querySelectorAll('[id^="tpl-"]')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id),
                width:img.naturalWidth, v:new URL(img.src).searchParams.get('v') };
        });
        const first = await snapshot();
        assert.equal(first.interval, period);
        started = performance.now() - first.age;
        const begin = performance.now();
        const expected = ['tpl-reliplan','tpl-hypotheek','tpl-vrije-slide'];
        let changes = 0, longest = 0, last = -1, changed = begin, maxGap = 0, previous = begin;
        let old, nextReport = 0;
        const applied = new Set();
        const issue = msg => { if (!errors.includes(msg)) { errors.push(msg); log('violation', { msg }); } };
        // One continuously open player. No page reloads, virtual clock or manual refresh.
        while (performance.now() - begin < duration || elapsed() < duration + 30_000) {
            const state = await snapshot();
            const t = elapsed(), now = performance.now();
            maxGap = Math.max(maxGap, now - previous);
            if (now - previous > 4500) issue('sampling gap');
            previous = now;
            if (Math.abs(t - state.age) > 4000) issue('player restarted');
            if (!state.active || state.visible.length !== 1 || state.visible[0] !== expected[state.index]) issue('unexpected template or timer');
            if (last !== state.index) {
                if (last !== -1 && state.index !== (last + 1) % 3) issue('incorrect order');
                longest = Math.max(longest, now - changed);
                if (last !== -1) changes++;
                last = state.index;
                changed = now;
                log('slide', { t, ...state });
            } else if (now - changed > 9500) issue('slideshow stalled');
            if (state.width && state.v) applied.add(state.v);
            if (t > minute && !state.width) issue('no rates image');
            if (t >= nextReport) {
                log('heartbeat', { t, changes, errors:errors.length, width:state.width });
                nextReport += 10 * minute;
            }
            if (!offline && !restored && t >= 2 * period - 12_000) {
                old = state.v;
                offline = true;
                await context.setOffline(true);
                log('offline', { t, old });
            }
            if (offline && (!old || !state.width || state.v !== old)) issue('failed to retain last image');
            if (offline && t >= 2 * period + 18_000) {
                await context.setOffline(false);
                offline = false;
                restored = true;
                log('online', { t });
            }
            if (restored && !reconnected && t > 2 * period + 35_000) issue('no automatic data recovery');
            await sleep(1500);
        }
        for (const n of [1,2,3,4]) {
            const hits = requests.filter(r => r.v && Math.abs(r.t - n * period) < 15_000);
            if (new Set(hits.map(r => r.v)).size !== 1) issue('missing or duplicate timer at minute ' + n * 30);
            if (n === 2) {
                if (!hits.some(r => r.offline && r.failed)) issue('no failed refresh while offline');
            } else if (!hits.some(r => r.status === 200 && applied.has(r.v))) issue('image not refreshed at minute ' + n * 30);
        }
        if (!reconnected || !requests.some(r => !r.v && r.status === 200)) issue('initial image or recovery missing');
        return { durationMs:Math.round(performance.now()-begin), changes, longest, maxGap, reconnected,
            rates:requests.map(({req,...data}) => data) };
    } finally {
        await page.screenshot({path:'results/player.png',timeout:5000}).catch(() => {});
        await chrome.close();
    }
});

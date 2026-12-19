const assert = require('node:assert/strict');

module.exports = async function tutorial(browser, base, width, installed = '1.2.90') {
    const page = await browser.newPage({viewport:{width,height:850}});
    const errors = [], writes = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', request => {
        if (request.method() !== 'GET' && !request.url().includes('/api/admin/')) writes.push(request.url());
    });
    page.setDefaultTimeout(9000);
    try {
        await page.goto(base+'/Updates');
        await page.locator('[data-nav=updates][aria-current=page]').waitFor({state:'attached'});
        await page.waitForFunction(version=>document.querySelector('#installed').textContent===version, installed);
        assert.match(await page.textContent('#updateWindow'),/02.00.*05.00/);
        for (const summary of await page.locator('main details summary').all()) {
            await summary.click();
            assert(await summary.evaluate(el=>el.parentElement.open));
        }
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.getByRole('link',{name:'Veilig oefenen'}).click();
        const click = selector=>page.locator(selector).click();
        const next = ()=>click('#tourNext');
        await page.locator('#tourSpotlight').waitFor();
        await next();
        assert(await page.isDisabled('#tourNext'));
        await click('#practiceCheck');
        assert.equal(await page.textContent('#available'),'1.2.91');
        await next();
        await click('#tourPause');
        await click('[data-start-tour=updates]');
        assert.match(await page.textContent('#tourCounter'),/3\/9/);
        assert.equal(await page.locator('#download').evaluate(el=>el.value),65);
        await click('#tourPrevious');
        await click('#tourRestart');
        await click('#tourSkip');
        await click('#practiceCheck');
        await click('#tourRestart');
        await next();
        await click('#practiceCheck');
        for(let i=0;i<5;i++) await next();
        await click('#practiceIgnore');
        assert(await page.isDisabled('#tourNext'));
        await click('#practiceReport');
        await next();
        assert.match(await page.textContent('#updateHistory'),/opnieuw gestart/);
        await next();
        assert(await page.isVisible('#approvalExpired'));
        assert(await page.isHidden('#download'));
        assert.equal(await page.textContent('#available'),'—');
        await next();
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage['signage.help.v1']).updates.status),'completed');
        await page.fill('#helpSearch','software-update');
        assert(await page.locator('#faqList details:visible').count()>=2);
        assert.deepEqual(errors,[]);
        assert.deepEqual(writes,[]);
        console.log('Dashboard en veilige oefening geslaagd op',width);
    } finally { await page.close(); }
};

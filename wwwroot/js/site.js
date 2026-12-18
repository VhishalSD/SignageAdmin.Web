(() => {
    const view = /^\/updates\/?$/i.test(location.pathname) ? 'updates' : location.pathname.toLowerCase().startsWith('/beheervoorbeeld') ? 'preview' : location.pathname.toLowerCase().startsWith('/live') ? 'live' : new URLSearchParams(location.search).get('view') || 'overview';
    document.querySelectorAll('[data-nav]').forEach(link => {
        const active = link.dataset.nav === view;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
    });
    const breadcrumb = document.getElementById('breadcrumb');
    if (breadcrumb) breadcrumb.textContent = document.querySelector('[data-nav].active')?.textContent.trim() || 'Werkruimte';
})();

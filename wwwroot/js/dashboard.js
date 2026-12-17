/* Presentation only: all production writes remain in the existing Razor handlers. */
(() => {
    const root = document.getElementById('dashboard');
    if (!root) return;
    const $ = id => document.getElementById(id);
    const zoom = $('imageZoom');
    $('zoomPreview').addEventListener('click', () => {
        zoom.querySelector('img').src = $('afbeeldingPreview').src;
        zoom.showModal();
    });
    zoom.addEventListener('close', () => zoom.querySelector('img').removeAttribute('src'));
    let status = 'all';
    let view = 'overview';
    function applyFilters() {
        const term = $('slideSearch').value.trim().toLocaleLowerCase('nl');
        const company = $('companyFilter').value;
        let count = 0;
        const rows = [...$('slideRows').children];
        rows.forEach(row => {
            const matches = (!term || (row.dataset.search || '').toLocaleLowerCase('nl').includes(term))
                && (!company || (company === 'vrije-slide' ? row.dataset.type === company : row.dataset.company === company))
                && (status === 'all' || row.dataset.active === String(status === 'active'));
            row.hidden = !matches;
            if (matches) count++;
        });
        $('emptySlides').hidden = count > 0;
        $('slideResultCount').textContent = `${count} van ${rows.length} slides`;
    }
    function resetFilters() {
        $('slideSearch').value = '';
        $('companyFilter').value = '';
        status = 'all';
        updateTabs();
        applyFilters();
    }
    function updateTabs() {
        document.querySelectorAll('[data-status]').forEach(button => {
            const active = button.dataset.status === status;
            button.classList.toggle('active', active);
            button.setAttribute('aria-selected', String(active));
            button.tabIndex = active ? 0 : -1;
        });
    }
    function showView(next, updateUrl = false) {
        view = ['overview', 'slides', 'help'].includes(next) ? next : 'overview';
        $('helpCenter').hidden = view !== 'help';
        $('slidesPanel').hidden = view === 'help';
        $('overviewStats').hidden = view !== 'overview';
        $('overviewTip').hidden = view !== 'overview';
        if (view === 'help') $('editorPanel').hidden = true;
        $('addSlide').hidden = view === 'help';
        const titles = {overview: ['Overzicht', 'Tijdens beheer toont het kantoorscherm de welkomstmelding. Controleer de slides in het beheervoorbeeld.'], slides: ['Slides beheren', 'Maak, orden en beheer de inhoud voor je scherm.'], help: ['Help & handleiding', 'Zoek een vraag of start een oefening met tijdelijke slides.']};
        $('pageTitle').textContent = titles[view][0];
        $('pageDescription').textContent = titles[view][1];
        $('breadcrumb').textContent = titles[view][0];
        document.querySelectorAll('[data-nav]').forEach(link => {
            const active = link.dataset.nav === view;
            link.classList.toggle('active', active);
            if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
        });
        if (updateUrl) {
            const url = new URL(location.href);
            url.searchParams.set('view', view);
            history.replaceState(null, '', url);
        }
    }
    function openEditor(scroll = true) {
        showView('slides');
        $('editorPanel').hidden = false;
        if (scroll) { $('editorPanel').scrollIntoView({block:'start', behavior:'smooth'}); $('typeSelect').focus({preventScroll:true}); }
    }
    window.SignageDashboard = {showView, openEditor, applyFilters, resetFilters, get view() { return view; }};
    $('addSlide').addEventListener('click', () => {
        if (window.SignageHelp?.active) { openEditor(); return; }
        // A fresh GET prevents editing an existing ID when choosing "add".
        location.href = '/?new=1&view=slides';
    });
    $('slideSearch').addEventListener('input', applyFilters);
    $('companyFilter').addEventListener('change', applyFilters);
    $('resetFilters').addEventListener('click', resetFilters);
    document.querySelectorAll('[data-status]').forEach(button => button.addEventListener('click', () => {
        status = button.dataset.status; updateTabs(); applyFilters();
    }));
    $('statusTabs').addEventListener('keydown', event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        const tabs = [...document.querySelectorAll('[data-status]')];
        let index = tabs.indexOf(document.activeElement);
        if (index < 0) return;
        event.preventDefault();
        index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[index].click(); tabs[index].focus();
    });
    document.querySelectorAll('img[data-media]').forEach(img => {
        img.addEventListener('error', () => { img.hidden = true; });
        const src = SignageMedia.resolve(img.dataset.media);
        if (src) img.src = src;
    });
    // Associate the retained form labels and add accessible, contextual explanations.
    const hints = {
        Type: 'Pand: aanbod van Reliplan of Vastgoed Experts. Hypotheek: het renteoverzicht. Vrije slide: een eigen afbeelding of PDF.',
        Bedrijf: 'Je keuze bepaalt het ontwerp en de velden. Reliplan heeft extra tekst; Vastgoed Experts heeft een energielabel.',
        Status: 'De status verschijnt op de pandslide. Kies bijvoorbeeld Te koop, Verkocht, Te huur, Verhuurd of Onder optie.',
        IsActief: 'Ja: deze slide doet mee op het scherm. Nee: je bewaart de slide, maar toont deze nog niet.',
        DurationSeconds: 'Het aantal seconden dat deze slide zichtbaar blijft. Minimaal 1 seconde. Voor veel tekst is 15 tot 20 seconden prettig.',
        Titel: 'Vul voor een pand het adres in. Geef een vrije slide een herkenbare naam, zoals Nieuwsbrief december.',
        Plaats: 'Vul de plaatsnaam van het pand in, bijvoorbeeld Rotterdam.',
        Prijs: 'Vul het bedrag in, bijvoorbeeld 450000. Het euroteken en de duizendtallen worden bij opslaan verzorgd.',
        PrijsSuffix: 'Kies k.k. voor kosten koper, v.o.n. voor vrij op naam of p.m. voor per maand. Je kunt dit ook leeg laten.',
        EnergieLabel: 'Alleen voor Vastgoed Experts. Vul het energielabel in, bijvoorbeeld A, A+ of B.',
        Afbeelding: 'Plak een directe link naar een afbeelding of een bestaand bestandspad. Controleer de preview voordat je opslaat.',
        VrijeSlideUpload: 'Kies JPG, JPEG, PNG, GIF of PDF. Bij bewerken blijft het huidige bestand behouden als je niets kiest. Een PDF krijgt hier een controlekaart.',
        Extra: 'Extra beschrijving voor Reliplan. Bij vrije slides kun je een toelichting bewaren; die wordt niet over je bestand heen getoond.'
    };
    Object.entries(hints).forEach(([name, text]) => {
        const field = $('slideEditorForm').elements.namedItem(name);
        if (!field) return;
        field.id ||= `field${name}`;
        const label = field.parentElement.querySelector('label');
        if (!label) return;
        label.htmlFor = field.id;
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'help-button'; button.textContent = '?';
        button.setAttribute('aria-label', `Hulp bij ${label.textContent.trim()}`);
        button.setAttribute('aria-expanded', 'false');
        const hint = document.createElement('div');
        hint.className = 'context-help'; hint.id = `hint${name}`; hint.hidden = true; hint.textContent = text;
        button.setAttribute('aria-controls', hint.id);
        field.setAttribute('aria-describedby', hint.id);
        label.after(button); field.after(hint);
        button.addEventListener('click', () => { hint.hidden = !hint.hidden; button.setAttribute('aria-expanded', String(!hint.hidden)); });
    });
    showView(root.dataset.editorOpen === 'true' ? 'slides' : new URLSearchParams(location.search).get('view'));
    updateTabs(); applyFilters();
})();

(() => {
    const byId = id => document.getElementById(id);
    const form = byId('checkUpdate');
    const button = form.querySelector('button');
    const date = value => value ? new Date(value).toLocaleString('nl-NL') : '—';
    let cooldown = 0, pending = false, previousCheck;
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (button.disabled || pending) return;
        pending = true;
        button.disabled = true;
        try {
            const response = await fetch(form.action, {method:'POST', body:new FormData(form)});
            if (!response.ok) throw Error();
            const {accepted} = await response.json();
            byId('updateFeedback').textContent = accepted ? 'Controle aangevraagd.' : 'Controle nu niet beschikbaar. Probeer het over een minuut opnieuw.';
            cooldown = Date.now() + 60000;
        } catch {
            byId('updateFeedback').textContent = 'Aanvraag mislukt. Vernieuw deze pagina.';
        } finally { pending = false; }
    });
    async function refresh() {
        try {
            const response = await fetch('/Updates?handler=Status', {cache:'no-store'});
            if (!response.ok) throw Error();
            const {installed, state} = await response.json();
            if (state?.checked && state.checked !== previousCheck) {
                previousCheck = state.checked;
                byId('updateFeedback').textContent = '';
            }
            byId('installed').textContent = installed;
            byId('signedVersion').textContent = state?.last?.version || '—';
            byId('approvalUntil').textContent = date(state?.last?.expires);
            byId('approvalExpired').hidden = !state?.expired;
            byId('available').textContent = state?.expired ? '—' : state?.available || '—';
            byId('checked').textContent = date(state?.checked);
            byId('updateMessage').textContent = state?.message || 'Geen verbinding met de Windows-updatefunctie.';
            byId('releaseNotes').textContent = state?.notes || 'Geen release-informatie beschikbaar.';
            byId('download').hidden = state?.expired || !state?.available;
            byId('download').value = state?.progress || 0;
            byId('percent').textContent = !byId('download').hidden ? byId('download').value + '% gedownload' : '';
            button.disabled = pending || !state?.enabled || state.busy || Date.now() < cooldown;
            const rows = (state?.history || []).map(entry => date(entry.time) + ' · ' + entry.message);
            if (!rows.length) rows.push('Nog geen meldingen beschikbaar.');
            byId('updateHistory').replaceChildren(...rows.map(text => {
                const li = document.createElement('li');
                li.className = 'list-group-item py-3 text-break';
                li.textContent = text;
                return li;
            }));
        } catch {
            button.disabled = true;
            byId('updateMessage').textContent = 'Verbinding verbroken. We proberen het opnieuw.';
        } finally { setTimeout(refresh, 3000); }
    }
    refresh();
})();

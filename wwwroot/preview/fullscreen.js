(() => {
    // The local admin player serves the same HTML at a different path.
    if (!/^\/preview\/(index\.html)?$/i.test(location.pathname)) return;

    const root = document.documentElement;
    const frame = window.frameElement;
    const host = frame ? frame.ownerDocument : document;
    const target = frame || root;
    const controls = document.getElementById('fullscreenControls');
    const button = frame ? host.getElementById('playerFullscreen') : controls.querySelector('button');
    const status = frame ? host.getElementById('fullscreenStatus') : controls.querySelector('[role=status]');
    if (!button || !status) return;

    const request = target.requestFullscreen || target.webkitRequestFullscreen;
    const exit = host.exitFullscreen || host.webkitExitFullscreen;
    const active = () => (host.fullscreenElement || host.webkitFullscreenElement) === target;
    let idle;
    function reveal() {
        if (frame || active()) return;
        controls.classList.remove('idle');
        clearTimeout(idle);
        idle = setTimeout(() => controls.classList.add('idle'), 5000);
    }
    controls.hidden = !!frame;
    reveal();
    if (!request || !exit || (host.fullscreenEnabled ?? host.webkitFullscreenEnabled) === false) {
        button.hidden = true;
        status.textContent = 'Volledig scherm is niet beschikbaar in deze browser of is geblokkeerd.';
        return;
    }

    function fit() {
        if (active()) {
            root.style.setProperty('--player-scale', Math.min(innerWidth / 1080, innerHeight / 1920));
        } else {
            root.style.removeProperty('--player-scale');
        }
    }
    function sync() {
        root.classList.toggle('player-fullscreen', active());
        button.hidden = active();
        status.textContent = '';
        fit();
        reveal();
    }
    function failed(error) {
        console.error('Volledig scherm mislukt', error);
        status.textContent = 'Volledig scherm mislukt. Controleer de browserrechten en probeer opnieuw.';
        reveal();
    }
    async function toggle() {
        try {
            if (active()) await exit.call(host);
            else await request.call(target);
        } catch (error) {
            failed(error);
        }
    }
    function key(event) {
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented ||
            event.target.isContentEditable || event.target.closest?.('input,textarea,select')) return;
        if (event.key.toLowerCase() === 'f') {
            event.preventDefault();
            toggle();
        }
    }
    // Fullscreen the persistent frame on /Live, or the document on the standalone player.
    // Never re-enter on resize or after the browser handles Escape.
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener('pagehide', event => { if (!event.persisted) listeners.abort(); });
    for (const prefix of ['', 'webkit']) {
        host.addEventListener(prefix + 'fullscreenchange', sync, options);
        host.addEventListener(prefix + 'fullscreenerror', failed, options);
    }
    host.addEventListener('keydown', key, options);
    if (frame) document.addEventListener('keydown', key);
    button.addEventListener('click', toggle, options);
    document.querySelector('.container').addEventListener('click', () => { if (!active()) toggle(); });
    document.addEventListener('pointermove', reveal);
    window.addEventListener('resize', fit);
    sync();
})();

(() => {
    // Generate per document: duplicated tabs can inherit sessionStorage from their opener.
    // getRandomValues also works on plain HTTP LAN origins, unlike randomUUID.
    const adminSessionId = Array.from(crypto.getRandomValues(new Uint8Array(16)),
        value => value.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem('signage.adminSessionId', adminSessionId); }
    catch { /* Keep the identity in memory when browser storage is unavailable. */ }

    function pingAdminStatus() {
        fetch('/api/admin/ping?sessionId=' + adminSessionId, { method: 'POST', keepalive: true })
            .catch(function () {
                // If the ping fails, the preview will automatically return to the normal slides after the timeout.
            });
    }

    function clearAdminStatus() {
        fetch('/api/admin/clear?sessionId=' + adminSessionId, { method: 'POST', keepalive: true })
            .catch(function () {
                // No user action is needed if clearing fails; the timeout still clears the active status.
            });
    }

    document.addEventListener('DOMContentLoaded', function () {
        pingAdminStatus();
        setInterval(pingAdminStatus, 5000);

        window.addEventListener('pagehide', clearAdminStatus);
        window.addEventListener('pageshow', pingAdminStatus); // Also restore presence after back/forward cache.

    });
})();

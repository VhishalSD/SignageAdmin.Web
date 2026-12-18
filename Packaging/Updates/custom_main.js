const {app} = require('electron');
const {randomBytes} = require('node:crypto');
exports.onStartup = () => {
    if (!app.isPackaged || process.platform !== 'win32' || process.arch !== 'x64') return;
    const secret = randomBytes(32).toString('hex');
    process.env.SIGNAGE_UPDATE_SESSION = secret;
    const trace = stage => {
        if (process.env.SIGNAGE_RESUME_PLAYER !== '1') return;
        try {
            const file = require('node:path').join(app.getPath('userData'), 'update-start.log');
            require('node:fs').writeFileSync(file, new Date().toISOString() + ' ' + stage);
        } catch (error) { console.error('Herstartlog mislukt', error.code); }
    };
    trace('host');
    app.whenReady().then(() => {
        trace('ready');
        return require('./updates.cjs').start(app, secret, trace);
    }).catch(error => {
        trace('startup-error ' + (error.code || error.name));
        console.error('Updates uitgeschakeld', error);
    });
};

const {app} = require('electron');
const {randomBytes} = require('node:crypto');
exports.onStartup = () => {
    if (!app.isPackaged || process.platform !== 'win32' || process.arch !== 'x64') return;
    const secret = randomBytes(32).toString('hex');
    process.env.SIGNAGE_UPDATE_SESSION = secret;
    app.whenReady().then(() => require('./updates.cjs').start(app, secret))
        .catch(error => console.error('Updates uitgeschakeld', error));
};

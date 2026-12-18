// Run from a native x64 Windows shell. Never change Core's RID checks.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

if (process.platform !== 'win32' || process.arch !== 'x64')
    throw Error('Gebruik Windows x64 met Node.js x64.');
if (process.versions.node.split('.')[0] !== '24')
    throw Error('Gebruik een actuele Node.js 24 LTS met npm 11.');
process.chdir(path.join(__dirname, '..'));
const project = 'SignageAdmin.Web.csproj';
const sdk = execFileSync('dotnet', ['--version'], { encoding: 'utf8' }).trim();
if (sdk !== '10.0.405') throw Error('Verwacht .NET SDK 10.0.405');
const npm = execFileSync('npm --version', { shell: true, encoding: 'utf8' }).trim();
if (!npm.startsWith('11.')) throw Error('Gebruik npm 11');
console.log({ sdk, node: process.version, npm });

// A fresh working copy keeps earlier publish output and local storage out of NSIS.
fs.mkdirSync('bin', { recursive: true });
const staging = fs.mkdtempSync(path.resolve('bin', 'nsis-'));
const output = path.join(staging, 'bin', 'installer');
for (const item of [project, 'Program.cs', 'packages.lock.json', 'appsettings.json',
    'appsettings.Development.json', 'Packaging', 'Models', 'Pages', 'Services', 'Properties', 'wwwroot']) {
    fs.cpSync(item, path.join(staging, item), {
        recursive: true,
        filter: file => !['bin', 'obj', 'node_modules'].includes(path.basename(file)) && !/^wwwroot[\\/](data|uploads)$/i.test(file)
    });
}
process.chdir(staging);
function dotnet(...args) {
    execFileSync('dotnet', args, { stdio: 'inherit' });
}
dotnet('restore', project, '--locked-mode', '-r', 'win-x64', '-p:NuGetAuditMode=all',
    '-warnaserror:NU1900,NU1901,NU1902,NU1903,NU1904,NU1905');
dotnet('publish', project, '--no-restore', '-c', 'Release', '-r', 'win-x64',
    '--self-contained', 'true', '-p:PublishUrl=' + output);
const root = path.resolve('bin/Release/net10.0/win-x64/publish');
const resources = path.join(output, 'win-unpacked', 'resources');
require('./verify.cjs')(root, resources);
const { version, productName } = require(path.join(root, 'app/package.json'));
const installer = path.join(output, productName + '-Setup-' + version + '.exe');
console.log(installer, createHash('sha256').update(fs.readFileSync(installer)).digest('hex'));

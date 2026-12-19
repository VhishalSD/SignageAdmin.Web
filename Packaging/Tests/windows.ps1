# Only for a disposable GitHub-hosted runner. Never exercise an installed user's profile.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$IsWindows) {
    throw 'Only run this test on a fresh hosted Windows runner'
}
$root = Join-Path $env:LOCALAPPDATA 'Signage Beheer'
$vault = Join-Path $env:LOCALAPPDATA 'Signage Beheer Backups'
$target = Join-Path $env:RUNNER_TEMP 'Signage Test'
foreach ($directory in $root, $vault, $target) {
    if (Test-Path -LiteralPath $directory) { throw "Non-empty test environment $directory" }
}

function Get-InstallationHashes {
    foreach ($folder in $target, $root) {
        if (Test-Path -LiteralPath $folder) {
            Get-ChildItem -LiteralPath $folder -Recurse -Force -File | Sort-Object FullName | ForEach-Object {
                '{0} {1}' -f $_.FullName, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
            }
        }
    }
}

function Invoke-TestInstaller([bool]$ExpectSuccess) {
    if (!$ExpectSuccess) {
        $before = @(Get-InstallationHashes)
        $reports = @(Get-ChildItem -LiteralPath $vault -Filter '*.error.txt').Count
    }
    $arguments = if ($ExpectSuccess) { '/S' } else { '/S --updated' }
    $process = Start-Process -FilePath $Installer -ArgumentList "$arguments /D=$target" -PassThru
    if (!$process.WaitForExit(300000)) { throw 'NSIS timeout' }
    if ($ExpectSuccess -and $process.ExitCode -ne 0) { throw "NSIS exit $($process.ExitCode)" }
    if (!$ExpectSuccess) {
        if ($process.ExitCode -eq 0) { throw 'NSIS accepted invalid data' }
        $after = @(Get-InstallationHashes)
        if (!$before.Count -or (Compare-Object $before $after)) { throw 'Failed upgrade changed files' }
        $errors = @(Get-ChildItem -LiteralPath $vault -Filter '*.error.txt' | Sort-Object LastWriteTimeUtc)
        if ($errors.Count -le $reports) { throw 'Missing guard failure report' }
        Write-Host "Upgrade blocked. $($before.Count) file hashes unchanged. $(Get-Content $errors[-1].FullName)"
    } else { Write-Host 'NSIS installation succeeded' }
}

Invoke-TestInstaller $true
foreach ($icon in 'AppIcon.ico','TrayIcon.png') {
    if ((Get-FileHash "$target/resources/bin/Properties/$icon").Hash -ne (Get-FileHash "Properties/$icon").Hash) {
        throw "Installed icon differs: $icon"
    }
}
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in 'DesktopDirectory','Programs') {
    $location = [Environment]::GetFolderPath($folder)
    $link = Join-Path $location 'Signage Beheer.lnk'
    if (!(Test-Path -LiteralPath $link)) { throw "Shortcut missing: $folder" }
    $shortcut = $shell.CreateShortcut($link)
    if ($shortcut.TargetPath -ne (Join-Path $target 'Signage Beheer.exe')) { throw 'Wrong shortcut target' }
    Write-Host "Shortcut $folder -> $($shortcut.TargetPath), icon $($shortcut.IconLocation)"
}
$guard = Join-Path $target 'resources/bin/SignageGuard.exe'
$legacy = Join-Path $target 'resources/bin/wwwroot'
$marker = Join-Path $target 'old-installation.marker'
if (!(Test-Path $guard)) { throw 'Recovery tool missing' }
Set-Content $marker 'old'
New-Item -ItemType Directory -Force -Path "$legacy/data", "$legacy/uploads" | Out-Null
Set-Content "$legacy/data/slides.json" '{'
Invoke-TestInstaller $false
if (!(Test-Path $marker)) { throw 'Old installation was removed before validation' }

Set-Content "$legacy/data/slides.json" '[{"Id":1,"Type":"vrije-slide","Afbeelding":"/uploads/test.png"}]'
Set-Content "$legacy/uploads/test.png" 'fixture'
$expected = (Get-FileHash "$legacy/data/slides.json").Hash
$media = (Get-FileHash "$legacy/uploads/test.png").Hash
New-Item -ItemType Directory -Force -Path "$root/data" | Out-Null
Set-Content "$root/data/slides.json" '[]'
Invoke-TestInstaller $false
if (!(Test-Path $marker)) { throw 'Conflict did not prevent uninstall' }
# Only move the synthetic conflict fixture, never delete data.
Move-Item "$root/data/slides.json" "$env:RUNNER_TEMP/conflict.json"
Invoke-TestInstaller $true
if (Test-Path $marker) { throw 'Old installation was not replaced' }
if (Test-Path "$vault/pending") { throw 'Upgrade incomplete' }
if ((Get-FileHash "$root/data/slides.json").Hash -ne $expected -or
    (Get-FileHash "$root/uploads/test.png").Hash -ne $media) { throw 'Migration changed data' }
$id = (Get-ChildItem "$vault/*.completed" | Get-Content | Where-Object { $_ -ne 'fresh' } | Select-Object -Last 1)
if (!$id) { throw 'Verified backup not found' }
Set-Content "$root/uploads/test.png" 'changed'
& $guard restore $id --confirm
if ($LASTEXITCODE -ne 0 -or (Get-FileHash "$root/uploads/test.png").Hash -ne $media) { throw 'Restore failed' }
Write-Host 'Legacy migration and verified restore succeeded'
Copy-Item $guard -Destination recovery/SignageGuard.exe

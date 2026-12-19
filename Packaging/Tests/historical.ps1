param(
    [Parameter(Mandatory)][ValidateSet('1.0.0','1.1.0','1.2.0')][string]$Version,
    [Parameter(Mandatory)][string]$Candidate,
    [Parameter(Mandatory)][string]$CandidateHash
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Only run on a disposable GitHub-hosted Windows runner'
}
$report = Join-Path $PWD 'results'
$target = Join-Path $env:LOCALAPPDATA 'Programs/Signage Beheer'
$root = Join-Path $env:LOCALAPPDATA 'Signage Beheer'
$vault = Join-Path $env:LOCALAPPDATA 'Signage Beheer Backups'
$desktop = Join-Path $target 'Signage Beheer.exe'
$backend = Join-Path $target 'resources/bin/SignageAdmin.Web.exe'
$guard = Join-Path $env:RUNNER_TEMP 'SignageGuard.exe'
$old = Join-Path $env:RUNNER_TEMP "original-$Version.exe"
$asset = @{
    '1.0.0' = @(593543277,'41dde21b71b7e6edcf4985dac9c1235db8ca4a2b9ebf347519951df97378939a')
    '1.2.0' = @(904163619,'3eeff3a20d551e919a827d2a9c48b3be33fdc2efe10163c266abdb489e54e907')
    '1.1.0' = @(900921388,'40188434872e717440cc519571a966d18b4dd37b4994573596255293a935e4e5')
}[$Version]
$token = $env:GH_TOKEN
Remove-Item Env:GH_TOKEN
$testTitle = "TEST-$Version-Rotterdam"
$base = 'http://127.0.0.1:8001'
$steps = [System.Collections.Generic.List[object]]::new()

function Record([string]$Stage, [string]$Details) {
    $steps.Add([ordered]@{ utc = [DateTime]::UtcNow; stage = $Stage; details = $Details })
    Write-Host "$Stage - $Details"
}
function Hash([string]$Path) {
    (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Inventory([string]$Path, [string]$Stage) {
    $items = @(foreach ($dir in 'data','uploads') {
        Get-ChildItem -LiteralPath (Join-Path $Path $dir) -File -Recurse -Force | ForEach-Object {
            "$(Hash $_.FullName)  $([IO.Path]::GetRelativePath($Path, $_.FullName))"
        }
    })
    $items = @($items | Sort-Object)
    $items | Set-Content "$report/$Stage.sha256"
    return $items
}
function Check-Data([string]$Stage, [string]$Path = $root) {
    $actual = @(Inventory $Path $Stage)
    if (Compare-Object $baseline $actual) { throw "Data mismatch at $Stage" }
    Record $Stage "$($actual.Count) files identical to original"
}
function Install([string]$File, [string]$Expected) {
    $process = Start-Process -FilePath $File -ArgumentList "/S" -PassThru
    if (!$process.WaitForExit(300000)) { throw "NSIS timeout for $Expected after 300 seconds" }
    if ($process.ExitCode -ne 0) {
        throw "NSIS failed for $Expected with exit code $($process.ExitCode), stage $($steps.Count), installer SHA-256 $(Hash $File)"
    }
    $locations = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
        Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Signage Beheer*' } |
        Select-Object DisplayName,DisplayVersion,UninstallString)
    $locations | ConvertTo-Json | Set-Content "$report/registry-$($steps.Count).json"
    if ($locations.Count -ne 1) { throw "Expected one registered Signage Beheer installation, found $($locations.Count)" }
    $uninstaller = [regex]::Match($locations[0].UninstallString, '^"([^"]+)"').Groups[1].Value
    if (!$uninstaller) { throw 'No registered uninstaller path' }
    $folder = Split-Path -Parent $uninstaller
    if ($steps.Count -gt 1 -and $folder -ne $target) { throw "Unexpected change of installation directory to $folder" }
    $script:target = $folder
    $script:desktop = Join-Path $folder 'Signage Beheer.exe'
    $script:backend = Join-Path $folder 'resources/bin/SignageAdmin.Web.exe'
    Record 'Installation folder' $folder
    $product = (Get-Item -LiteralPath $desktop).VersionInfo.ProductVersion
    if (!$product.StartsWith($Expected)) { throw "Expected $Expected, installed $product" }
    Record "Installed $Expected" "Desktop $(Hash $desktop) backend $(Hash $backend)"
}
function Check-Startup([string]$Stage) {
    if (Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue) { throw 'Port already busy' }
    $app = Start-Process -FilePath $desktop -WorkingDirectory $target -PassThru
    try {
        $ready = $false
        for ($i = 0; $i -lt 90; $i++) {
            Start-Sleep -Seconds 1
            $app.Refresh()
            if ($app.HasExited) { throw "Electron exited $($app.ExitCode)" }
            if ($app.MainWindowHandle -eq 0) { continue }
            try {
                if ((Invoke-RestMethod "$base/api/admin/status" -TimeoutSec 3).isActive) {
                    $ready = $true
                    break
                }
            } catch { if ($i % 10 -eq 0) { Write-Host $_.Exception.Message } }
        }
        if (!$ready) { throw "No Electron window with active admin session for $Stage" }
        $page = Invoke-WebRequest "$base/" -TimeoutSec 10
        if (!$page.Content.Contains($testTitle)) { throw 'Fixture missing from dashboard' }
        $download = Join-Path $env:RUNNER_TEMP 'served.png'
        Invoke-WebRequest "$base/uploads/sample.png" -OutFile $download -TimeoutSec 10
        if ((Hash $download) -ne $pngHash) { throw 'Served image differs' }
        Record $Stage "Window $($app.MainWindowTitle), active session, dashboard and upload OK"
    } finally {
        # The close button minimizes to tray. Stop only this test process tree.
        if (!$app.HasExited) {
            taskkill.exe /PID $app.Id /T /F
            if ($LASTEXITCODE -ne 0) { throw 'Cannot stop Electron test tree' }
        }
        Start-Sleep -Seconds 3
        if (Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue) { throw 'Backend still active' }
    }
}

Start-Transcript -Path "$report/transcript.txt"
$outcome = 'failed'
try {
    foreach ($path in $root,$vault,$target,$guard,$old) {
        if (Test-Path -LiteralPath $path) { throw "Not a clean test profile: $path" }
    }
    try {
        Invoke-WebRequest "https://api.github.com/repos/$env:GITHUB_REPOSITORY/releases/assets/$($asset[0])" -Headers @{
            Authorization = "Bearer $token"; Accept = 'application/octet-stream'
        } -OutFile $old -TimeoutSec 180
    } catch { throw "Original installer $Version unavailable (asset $($asset[0])). No substitute allowed. $($_.Exception.Message)" }
    $token = $null
    if ((Hash $old) -ne $asset[1]) { throw "Invalid original $Version SHA-256" }
    if ((Hash $Candidate) -ne $CandidateHash) { throw 'Candidate SHA-256 mismatch' }
    Record 'Verified installers' "Original $($asset[1]) candidate $CandidateHash"

    Install $old $Version
    $desktopHash = Hash $desktop
    $backendHash = Hash $backend
    New-Item -ItemType Directory -Path "$root/data","$root/uploads" -Force | Out-Null
    Copy-Item Properties/TrayIcon.png "$root/uploads/sample.png"
    Copy-Item Properties/TrayIcon.png "$root/uploads/second.png"
    $pngHash = Hash "$root/uploads/sample.png"
    @(
        @{ Id=11; Type='pand'; Titel=$testTitle; Bedrijf='Reliplan'; Plaats='Rotterdam'; Prijs='123456'; Status='Te koop'; Afbeelding='/uploads/sample.png'; IsActief=$true; Volgorde=1; DurationSeconds=11 }
        @{ Id=12; Type='vrije-slide'; Titel='TEST media'; Afbeelding='/uploads/second.png'; IsActief=$false; Volgorde=2; DurationSeconds=8 }
        @{ Id=13; Type='hypotheek'; Titel='TEST rente'; Bedrijf='De Financiële Experts'; IsActief=$true; Volgorde=3; DurationSeconds=17 }
    ) | ConvertTo-Json | Set-Content "$root/data/slides.json" -Encoding utf8
    $baseline = @(Inventory $root 'baseline')
    if ($baseline.Count -ne 3) { throw 'Unexpected baseline' }
    Check-Startup 'original-start'
    Check-Data 'before-upgrade'
    # 1.2.0 already records the clean installation. Check that marker independently.
    $existing = @{}
    if (Test-Path -LiteralPath $vault) {
        foreach ($marker in Get-ChildItem -LiteralPath $vault -File -Filter '*.completed') {
            if ((Get-Content -LiteralPath $marker.FullName -Raw).Trim() -cne 'fresh') {
                throw 'Unexpected backup before upgrade'
            }
            $existing[$marker.FullName] = Hash $marker.FullName
        }
    }
    $expectedFresh = if ($Version -eq '1.2.0') { 1 } else { 0 }
    if ($existing.Count -ne $expectedFresh) { throw 'Unexpected clean-install marker count' }
    Record 'clean-install markers' "$($existing.Count) verified"
    Install $Candidate '1.2.1'
    Check-Data 'after-upgrade'
    if (Test-Path "$vault/pending") { throw 'Upgrade incomplete' }
    foreach ($marker in $existing.Keys) {
        if ((Hash $marker) -ne $existing[$marker]) { throw 'Clean-install marker changed' }
    }
    $completed = @(Get-ChildItem -LiteralPath $vault -File -Filter '*.completed' |
        Where-Object { !$existing.ContainsKey($_.FullName) })
    if ($completed.Count -ne 1) { throw 'Expected exactly one completed backup' }
    $id = (Get-Content $completed[0].FullName -Raw).Trim()
    if ($id -notmatch '^[a-f0-9]{32}$') { throw 'Missing verified snapshot' }
    if ((Hash "$vault/$id/manifest.json") -ne (Get-Content "$vault/$id/verified.sha256" -Raw).Trim()) {
        throw 'Backup manifest SHA-256 mismatch'
    }
    Check-Data 'backup' "$vault/$id"
    Copy-Item "$vault/$id/manifest.json","$vault/$id/verified.sha256" -Destination $report
    Check-Startup 'candidate-start'
    Check-Data 'after-candidate-start'
    Copy-Item "$target/resources/bin/SignageGuard.exe" $guard
    Record 'Guard' (Hash $guard)

    # Roll back software before restoring data, using the verifier outside the install tree.
    Set-Content "$root/data/slides.json" '[]'
    Set-Content "$root/uploads/sample.png" 'changed'
    $changed = @(Inventory $root 'before-rollback')
    if (!(Compare-Object $baseline $changed)) { throw 'Expected changed fixture' }
    $uninstall = @(Get-ChildItem $target -Filter 'Uninstall*.exe')
    if ($uninstall.Count -ne 1) { throw 'Uninstaller missing' }
    $un = Start-Process -FilePath $uninstall[0].FullName -ArgumentList '/S' -Wait -PassThru
    if ($un.ExitCode -ne 0 -or (Test-Path $desktop)) { throw 'Candidate uninstall failed' }
    if (Compare-Object $changed @(Inventory $root 'after-uninstall')) { throw 'Uninstall changed data' }
    if ((Hash $old) -ne $asset[1]) { throw 'Original installer changed' }
    Install $old $Version
    if ((Hash $desktop) -ne $desktopHash -or (Hash $backend) -ne $backendHash) { throw 'Wrong rollback binaries' }
    if (Compare-Object $changed @(Inventory $root 'after-reinstall')) { throw 'Reinstallation changed data' }
    & $guard restore $id --confirm
    if ($LASTEXITCODE -ne 0) { throw 'Guard restore failed' }
    Check-Data 'after-restore'
    Check-Startup 'rollback-start'
    Check-Data 'after-rollback-start'
    $outcome = 'passed'
} catch {
    Record 'failure' "$($_.Exception.Message) $($_.ScriptStackTrace)"
    throw
} finally {
    [ordered]@{ version=$Version; commit=$env:GITHUB_SHA; run=$env:GITHUB_RUN_ID; result=$outcome; steps=$steps } |
        ConvertTo-Json -Depth 6 | Set-Content "$report/result.json"
    if (Test-Path $vault) { Get-ChildItem "$vault/*.error.txt" | Copy-Item -Destination $report }
    Stop-Transcript
}

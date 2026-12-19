$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Only run on a disposable hosted Windows runner'
}
Start-Transcript results/runner.txt
try {
    $root = Join-Path $env:LOCALAPPDATA 'Signage Beheer'
    $folder = Join-Path $env:LOCALAPPDATA 'Programs/Signage Beheer'
    foreach ($path in $root,$folder,"$root Backups") {
        if (Test-Path $path) { throw "Expected a clean runner: $path" }
    }
    $installer = (Resolve-Path 'candidate/Signage Beheer-Setup-1.2.1.exe').Path
    if ((Get-FileHash $installer).Hash -ne $env:INSTALLER_SHA256) { throw 'Wrong installer SHA-256' }
    $setup = Start-Process $installer -ArgumentList '/S' -PassThru
    if (!$setup.WaitForExit(300000) -or $setup.ExitCode -ne 0) { throw 'Installation failed' }
    $env:EXE = Join-Path $folder 'Signage Beheer.exe'
    if (!(Get-Item $env:EXE).VersionInfo.ProductVersion.StartsWith('1.2.1')) { throw 'Incorrect installed version' }
    New-Item -ItemType Directory -Path "$root/data","$root/uploads" -Force | Out-Null
    Copy-Item Properties/TrayIcon.png "$root/uploads/test.png"
    @(
        @{ Id=1; Titel='TEST PAND'; Type='pand'; Bedrijf='Reliplan'; Afbeelding='/uploads/test.png'; IsActief=$true; Volgorde=1; DurationSeconds=5 }
        @{ Id=2; Titel='TEST RENTE'; Type='hypotheek'; IsActief=$true; Volgorde=2; DurationSeconds=5 }
        @{ Id=3; Titel='TEST MEDIA'; Type='vrije-slide'; Afbeelding='/uploads/test.png'; IsActief=$true; Volgorde=3; DurationSeconds=5 }
    ) | ConvertTo-Json | Set-Content "$root/data/slides.json" -Encoding utf8
    $before = (Get-FileHash "$root/data/slides.json").Hash
    if ($env:SUITE -eq 'desktop') {
        node "$PSScriptRoot/desktop.cjs"
        if ($LASTEXITCODE) { throw 'Desktop checks failed' }
    } elseif ($env:SUITE -eq 'soak') {
        $app = Start-Process $env:EXE -WorkingDirectory $folder -PassThru
        $ready = $false
        for ($i=0; $i -lt 90; $i++) {
            Start-Sleep 1
            $app.Refresh()
            if ($app.HasExited) { throw 'Electron stopped' }
            if ($app.MainWindowHandle -ne 0) {
                try { $ready = (Invoke-RestMethod 'http://localhost:8001/api/admin/status' -TimeoutSec 3).isActive } catch { continue }
                if ($ready) { break }
            }
        }
        if (!$ready -or !$app.CloseMainWindow()) { throw 'Cannot close dashboard to tray' }
        $test = Start-Process node -ArgumentList "`"$PSScriptRoot/soak.cjs`"" -PassThru -NoNewWindow
        $samples = @{}
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $cores = [Environment]::ProcessorCount
        while (!$test.HasExited) {
            $time = $clock.Elapsed.TotalSeconds
            foreach ($group in 'Signage Beheer','SignageAdmin.Web','chrome') {
                $processes = @(Get-Process -Name $group -ErrorAction SilentlyContinue)
                $cpu = 0.0
                $totalSeconds = 0.0
                $working = 0
                $private = 0
                foreach ($p in $processes) {
                    $key = "$group-$($p.Id)"
                    $seconds = $p.TotalProcessorTime.TotalSeconds
                    $totalSeconds += $seconds
                    if ($samples.ContainsKey($key)) {
                        $cpu += [Math]::Max(0.0, ($seconds - $samples[$key].cpu) * 100 / ($time - $samples[$key].time) / $cores)
                    }
                    $samples[$key] = @{ cpu=$seconds; time=$time }
                    $working += $p.WorkingSet64
                    $private += $p.PrivateMemorySize64
                }
                [pscustomobject]@{utc=[DateTime]::UtcNow.ToString('o'); elapsed=[int]$time; group=$group; count=$processes.Count
                    pids=($processes.Id -join ';'); cpuSeconds=$totalSeconds; cpuPercent=[Math]::Round($cpu,6); workingBytes=$working; privateBytes=$private
                } | Export-Csv results/resources.csv -Append -NoTypeInformation
            }
            if ($app.HasExited -or !(Get-Process SignageAdmin.Web -ErrorAction SilentlyContinue)) { throw 'Desktop or backend stopped' }
            [void]$test.WaitForExit(30000)
        }
        $rows = Import-Csv results/resources.csv
        foreach ($group in 'Signage Beheer','SignageAdmin.Web','chrome') {
            $data = @($rows | Where-Object { $_.group -eq $group -and [int]$_.count -gt 0 })
            if ($data.Count -lt 235 -or !($data | Where-Object { [double]$_.cpuPercent -gt 0 })) {
                throw "Incomplete resource measurements for $group"
            }
        }
        if ($test.ExitCode -ne 0) { throw "Player check failed $($test.ExitCode)" }
    } else { throw 'Unknown test suite' }
    if ($before -ne (Get-FileHash "$root/data/slides.json").Hash) { throw 'Unexpected storage change' }
} finally {
    Stop-Transcript
}

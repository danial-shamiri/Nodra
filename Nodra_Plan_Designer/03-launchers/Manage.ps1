param([ValidateSet('Start', 'Stop')][string]$Action)
$ErrorActionPreference = 'Stop'
try {
    $projectRoot = Split-Path $PSScriptRoot -Parent
    $toolsPath = Join-Path $projectRoot '02-tools'
    $nodePath = Join-Path $toolsPath 'runtime\win-x64\node.exe'
    if (-not (Test-Path -LiteralPath $nodePath)) { $nodePath = (Get-Command node -ErrorAction Stop).Source }
    $entryPath = Join-Path $toolsPath 'serve.cjs'
    if ($Action -eq 'Start') {
        # The server detects an existing instance and opens its page.
        Start-Process -FilePath $nodePath -ArgumentList ('"{0}" --open' -f $entryPath) -WorkingDirectory $projectRoot -WindowStyle Hidden
        Write-Host 'Starting Plan Designer...'
    } else {
        $stopped = 0
        # Only terminate this checkout's servers, including LAN instances.
        $processes = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'"
        foreach ($process in $processes) {
            $command = $process.CommandLine
            $belongsHere = $command -and ($command.IndexOf($toolsPath, [StringComparison]::OrdinalIgnoreCase) -ge 0)
            if ($belongsHere -and $command -match '(serve|01-preview|02-lan)\.cjs') {
                Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
                $stopped++
            }
        }
        Write-Host "Stopped $stopped Plan Designer process(es)."
    }
} catch {
    Write-Host "Launcher error: $($_.Exception.Message)"
    exit 1
}

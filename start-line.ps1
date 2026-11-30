$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$logPath = Join-Path $PSScriptRoot '.line-tunnel.log'
$proxyPath = Join-Path $PSScriptRoot 'server\lineCallbackProxy.mjs'
$cloudflaredPath = Join-Path $PSScriptRoot 'cloudflared.exe'
$envPath = Join-Path $PSScriptRoot '.env.local'
if (-not (Test-Path -LiteralPath $cloudflaredPath)) { throw 'cloudflared.exe not found in the project folder.' }
if (-not (Test-Path -LiteralPath $envPath)) { throw '.env.local not found.' }

try { $proxyResponse = Invoke-WebRequest -Uri 'http://127.0.0.1:4178/' -UseBasicParsing -ErrorAction Stop }
catch { $proxyResponse = $_.Exception.Response }
if (-not $proxyResponse -or [int]$proxyResponse.StatusCode -ne 404) {
  Start-Process -FilePath 'node.exe' -ArgumentList "`"$proxyPath`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
}

$tunnel = Get-CimInstance Win32_Process -Filter "name = 'cloudflared.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.ExecutablePath -eq $cloudflaredPath -and $_.CommandLine -like '*127.0.0.1:4178*' } | Select-Object -First 1
if (-not $tunnel -or -not (Test-Path -LiteralPath $logPath) -or -not (Select-String -LiteralPath $logPath -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -Quiet)) {
  if (Test-Path -LiteralPath $logPath) { Clear-Content -LiteralPath $logPath }
  Start-Process -FilePath $cloudflaredPath -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:4178', '--no-autoupdate', '--logfile', "`"$logPath`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
}
$baseUrl = $null
for ($attempt = 0; $attempt -lt 30 -and -not $baseUrl; $attempt++) {
  if (Test-Path -LiteralPath $logPath) {
    $logText = [string](Get-Content -LiteralPath $logPath -Raw)
    $matchesFound = [regex]::Matches($logText, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($matchesFound.Count -gt 0) { $baseUrl = $matchesFound[$matchesFound.Count - 1].Value }
  }
  if (-not $baseUrl) { Start-Sleep -Seconds 1 }
}
if (-not $baseUrl) { throw 'Could not start the LINE tunnel. Check .line-tunnel.log and your internet connection.' }
$callback = "$baseUrl/api/task-notifications/line/callback"
$content = Get-Content -LiteralPath $envPath -Raw
if ($content -match '(?m)^LINE_LOGIN_CALLBACK_URL=.*$') {
  $content = $content -replace '(?m)^LINE_LOGIN_CALLBACK_URL=.*$', "LINE_LOGIN_CALLBACK_URL=`"$callback`""
} else { $content = $content.TrimEnd() + "`r`nLINE_LOGIN_CALLBACK_URL=`"$callback`"`r`n" }
[System.IO.File]::WriteAllText($envPath, $content, [System.Text.UTF8Encoding]::new($false))
Write-Host "`nLINE Login Callback URL (register this in LINE Developers Console):`n$callback`n"
Write-Host 'Leave this window open. Press Ctrl+C to stop the app.'
npm.cmd run dev -- --strictPort

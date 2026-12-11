# Visual/JS smoke check driven over Chrome DevTools Protocol (headless Edge). No node/python needed.
# Usage: powershell -File tests\visual-check.ps1 [-BaseUrl http://localhost:5080] [-Out <dir>]
# Run the app against a COPY of the database: this script PUTs /api/state and POSTs /api/shown.
param([string]$BaseUrl = 'http://localhost:5080', [string]$Out = "$PSScriptRoot\shots")
$ErrorActionPreference = 'Stop'
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
New-Item -ItemType Directory $Out -Force | Out-Null
$prof = Join-Path $env:TEMP 'cb-edge-prof'
$proc = Start-Process $edge -PassThru -ArgumentList "--headless=new --remote-debugging-port=9333 --user-data-dir=$prof --no-first-run about:blank"
Start-Sleep 3
$tab = (Invoke-RestMethod 'http://localhost:9333/json') | Where-Object type -eq 'page' | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ws.ConnectAsync($tab.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
$script:id = 0; $script:events = @()
function Recv {
  $buf = New-Object byte[] 4MB; $sb = ''
  do {
    $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, [Threading.CancellationToken]::None).Result
    $sb += [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count)
  } while (-not $r.EndOfMessage)
  $sb | ConvertFrom-Json
}
function Cdp($method, $params = @{}) {
  $script:id++; $my = $script:id
  $json = @{ id = $my; method = $method; params = $params } | ConvertTo-Json -Depth 10 -Compress
  $b = [Text.Encoding]::UTF8.GetBytes($json)
  $ws.SendAsync([ArraySegment[byte]]$b, 'Text', $true, [Threading.CancellationToken]::None).Wait()
  while ($true) {
    $m = Recv
    if ($m.id -eq $my) { return $m.result }
    if ($m.method) { $script:events += $m }
  }
}
function Ev($js) { (Cdp 'Runtime.evaluate' @{ expression = $js; returnByValue = $true; awaitPromise = $true }).result.value }
function Pump($ms) { Start-Sleep -Milliseconds $ms; Ev '1' | Out-Null }
function Shot($name, $w, $dark) {
  $t = $(if ($dark) { 'dark' } else { 'light' })
  Cdp 'Emulation.setDeviceMetricsOverride' @{ width = $w; height = 800; deviceScaleFactor = 1; mobile = ($w -lt 500) } | Out-Null
  Cdp 'Emulation.setEmulatedMedia' @{ features = @(@{ name = 'prefers-color-scheme'; value = $t }) } | Out-Null
  Ev "localStorage.setItem('ciaobella.theme','$t')" | Out-Null
  Cdp 'Page.navigate' @{ url = "$BaseUrl/" } | Out-Null
  Pump 1800
  Ev "document.documentElement.setAttribute('data-theme','$t')" | Out-Null
  Pump 600
  $script:cur = "$name-$w-$t"
  Cap
}
function Cap {
  $png = Cdp 'Page.captureScreenshot' @{ format = 'png'; captureBeyondViewport = $true }
  [IO.File]::WriteAllBytes("$Out\$($script:cur).png", [Convert]::FromBase64String($png.data))
  $ov = Ev '(document.documentElement.scrollWidth > innerWidth) ? "HSCROLL " + document.documentElement.scrollWidth : "ok"'
  "{0}: horizontal overflow = {1}" -f $script:cur, $ov
}
function Put($state) { Invoke-RestMethod "$BaseUrl/api/state" -Method Put -ContentType 'application/json' -Body $state | Out-Null }

Cdp 'Page.enable' | Out-Null; Cdp 'Runtime.enable' | Out-Null; Cdp 'Log.enable' | Out-Null
$profile = '{"profile":{"level":"B2","focus":"chat","lang":"nl"},"queue":[],"streak":3,"last":"2026-12-10"}'
Invoke-RestMethod "$BaseUrl/api/shown" -Method Post -ContentType 'application/json' -Body '{"key":"v:essere","kind":"verb","ok":true}' | Out-Null
Invoke-RestMethod "$BaseUrl/api/shown" -Method Post -ContentType 'application/json' -Body '{"key":"v:avere","kind":"verb","ok":false}' | Out-Null
foreach ($w in 360, 768, 1280) {
  foreach ($dark in $false, $true) {
    $t = $(if ($dark) { 'dark' } else { 'light' })
    Put '{"profile":null,"queue":[],"streak":0,"last":null}'
    Shot 'onboarding' $w $dark
    Put $profile
    Shot 'home' $w $dark
    Ev "document.querySelector('[data-tab=stats]').click()" | Out-Null
    Pump 1800; $script:cur = "stats-$w-$t"; Cap
    Ev "document.querySelector('[data-tab=verbs]').click()" | Out-Null
    Pump 800; $script:cur = "session-$w-$t"; Cap
  }
}
Put $profile; Cdp 'Page.navigate' @{ url = "$BaseUrl/" } | Out-Null; Pump 1500
"A11Y: " + (Ev @'
JSON.stringify({lang:document.documentElement.lang, live:!!document.querySelector('[aria-live]'),
 navLabel:!!document.querySelector('nav[aria-label]'), imgsNoAlt:[...document.querySelectorAll('img:not([alt])')].length,
 unlabeledButtons:[...document.querySelectorAll('button')].filter(b=>!(b.textContent.trim()||b.getAttribute('aria-label'))).length,
 viewport:!!document.querySelector('meta[name=viewport]'), h1:document.querySelectorAll('h1').length})
'@)
$errs = $script:events | Where-Object { $_.method -eq 'Runtime.exceptionThrown' -or ($_.method -eq 'Log.entryAdded' -and $_.params.entry.level -eq 'error') -or ($_.method -eq 'Runtime.consoleAPICalled' -and $_.params.type -eq 'error') }
"CONSOLE ERRORS: $(@($errs).Count)"
$errs | ForEach-Object { $_ | ConvertTo-Json -Depth 6 -Compress | ForEach-Object { $_.Substring(0, [Math]::Min(400, $_.Length)) } }
Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object CommandLine -like "*cb-edge-prof*" | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }

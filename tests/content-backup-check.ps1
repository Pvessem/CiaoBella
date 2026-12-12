# Content/back-up test driver (headless Edge over CDP, no node needed).
# Usage: powershell -File tests\content-backup-check.ps1   (starts its own server on 8791 and Edge on 9334)
# Scratch files go to tests\.fx, tests\.shots, tests\.prof, tests\.mode, tests\.reqlog and are removed at the end.
param([switch]$OnlyLate)
$ErrorActionPreference = 'Stop'
$TD = $PSScriptRoot; $Port = 8791; $B = "http://localhost:$Port"
$fx = "$TD\.fx"; $shots = "$TD\.shots"; $prof = "$TD\.prof"
New-Item -ItemType Directory $fx, $shots -Force | Out-Null
Remove-Item "$TD\.mode", "$TD\.reqlog" -ErrorAction SilentlyContinue
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$srv = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList "-NoProfile -File `"$TD\serve-content.ps1`" -Port $Port"
$proc = Start-Process $edge -PassThru -ArgumentList "--headless=new --remote-debugging-port=9334 --user-data-dir=$prof --no-first-run about:blank"
Start-Sleep 4
$tab = (Invoke-RestMethod 'http://localhost:9334/json') | Where-Object type -eq 'page' | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$ws.ConnectAsync($tab.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
$script:id = 0; $script:events = @(); $script:res = @()
function Recv {
  $buf = New-Object byte[] 4MB; $sb = ''
  do { $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, [Threading.CancellationToken]::None).Result
    $sb += [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count) } while (-not $r.EndOfMessage)
  $sb | ConvertFrom-Json
}
function Cdp($method, $params = @{}) {
  $script:id++; $my = $script:id
  $json = @{ id = $my; method = $method; params = $params } | ConvertTo-Json -Depth 10 -Compress
  $b = [Text.Encoding]::UTF8.GetBytes($json)
  $ws.SendAsync([ArraySegment[byte]]$b, 'Text', $true, [Threading.CancellationToken]::None).Wait()
  while ($true) { $m = Recv; if ($m.id -eq $my) { return $m.result }; if ($m.method) { $script:events += $m } }
}
function Ev($js) { $r = Cdp 'Runtime.evaluate' @{ expression = $js; returnByValue = $true; awaitPromise = $true }; if ($r.exceptionDetails) { "EVALERR: " + $r.exceptionDetails.exception.description } else { $r.result.value } }
function Pump($ms) { Start-Sleep -Milliseconds $ms; Ev '1' | Out-Null }
function Chk($name, $ok, $detail) { $s = $(if ($ok) { 'PASS' } else { 'FAIL' }); $line = "$s  $name  $detail"; $script:res += $line; $line }
function Errs { @($script:events | Where-Object { -not ($_.method -eq 'Log.entryAdded' -and $_.params.entry.url -match '/api/') -and -not ($_.method -eq 'Runtime.exceptionThrown' -and $_.params.exceptionDetails.exception.description -match 'Receiving end') } | Where-Object { $_.method -eq 'Runtime.exceptionThrown' -or ($_.method -eq 'Runtime.consoleAPICalled' -and $_.params.type -eq 'error') -or ($_.method -eq 'Log.entryAdded' -and $_.params.entry.level -eq 'error') }) }
function ErrTxt { (Errs | ForEach-Object { if ($_.method -eq 'Runtime.exceptionThrown') { 'EXC:' + $_.params.exceptionDetails.exception.description } elseif ($_.method -eq 'Log.entryAdded') { 'LOG:' + $_.params.entry.text + ' ' + $_.params.entry.url } else { 'CON:' + ($_.params.args | ForEach-Object { $_.value }) } }) -join ' | ' }
function Js($s) { ConvertTo-Json $s -Compress }
function Mode($m) { if ($null -eq $m) { Remove-Item "$TD\.mode" -ErrorAction SilentlyContinue } else { Set-Content "$TD\.mode" $m -Encoding ASCII } }
function Viewport($w, $dark) {
  Cdp 'Emulation.setDeviceMetricsOverride' @{ width = $w; height = 800; deviceScaleFactor = 1; mobile = ($w -lt 500) } | Out-Null
  $t = $(if ($dark) { 'dark' } else { 'light' })
  Cdp 'Emulation.setEmulatedMedia' @{ features = @(@{ name = 'prefers-color-scheme'; value = $t }) } | Out-Null
}
function Load($ls, $mode, $wait = 1800) {
  Mode $mode
  Cdp 'Page.navigate' @{ url = "$B/manifest.webmanifest" } | Out-Null; Pump 400
  Ev 'localStorage.clear()' | Out-Null
  Cdp 'Page.navigate' @{ url = "$B/manifest.webmanifest" } | Out-Null; Pump 300
  if ($ls) { foreach ($k in $ls.Keys) { Ev "localStorage.setItem($(Js $k),$(Js $ls[$k]))" | Out-Null } }
  $script:events = @()
  Cdp 'Page.navigate' @{ url = "$B/index.html" } | Out-Null; Pump $wait
}
function WriteFx($name, $obj, [switch]$raw) { $p = "$fx\$name"; if ($raw) { [IO.File]::WriteAllText($p, $obj, (New-Object Text.UTF8Encoding $false)) } else { [IO.File]::WriteAllText($p, (ConvertTo-Json $obj -Depth 8 -Compress), (New-Object Text.UTF8Encoding $false)) }; $p }
function Shot($name) { $png = Cdp 'Page.captureScreenshot' @{ format = 'png'; captureBeyondViewport = $true }; [IO.File]::WriteAllBytes("$shots\$name.png", [Convert]::FromBase64String($png.data)) }
function Booted { Ev "!!document.querySelector('#app h1')" }
function VCount { Ev "(function(){document.querySelector('[data-act=manage]').click();var m=document.body.innerText.match(/(\d+) werkwoorden beschikbaar/);document.querySelector('#app [data-act=home]').click();return m?+m[1]:-1})()" }

$PROFILE = '{"profile":{"level":"B2","focus":"food","lang":"nl"},"queue":[],"streak":0,"last":null,"sessions":0}'
$SHOWN0 = '{"p:1":{"times":1,"wrong":0,"last":"2026-12-01T10:00:00.000Z"}}'
$rc = Get-Content 'C:\temp\ciaobella\wwwroot\content.json' -Raw -Encoding UTF8 | ConvertFrom-Json; $nP = @($rc.phrases).Count
$base = @{ 'ciaobella.v1' = $PROFILE; 'ciaobella.shown.v1' = $SHOWN0 }

Cdp 'Page.enable' | Out-Null; Cdp 'Runtime.enable' | Out-Null; Cdp 'Log.enable' | Out-Null
Viewport 412 $false

$runJs = @'
window.__xss = undefined;
window.__runSess = async function (sel) {
  const d = document, seen = []; const b = d.querySelector(sel); if (!b) return 'nobtn';
  b.click(); let done = false;
  for (let i = 0; i < 150; i++) {
    await new Promise(r => setTimeout(r, 12));
    const form = d.querySelector('#tform, #vform');
    if (form) { const a = d.querySelector('#ans'); a.value = 'x'; form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); }
    else if (d.querySelector('#obank')) { d.querySelectorAll('#obank .tile').forEach(t => t.click()); const c = d.querySelector('[data-act=ocheck]'); if (c) c.click(); }
    seen.push(d.getElementById('app').innerText);
    window.__bad = (window.__bad || 0) + d.querySelectorAll('#app img, #app script, #app [onerror], #app [onload]').length;
    if (d.querySelector('#app [data-act=home]:not(.chip)')) { done = true; break; }
    const n = d.querySelector('[data-act=next]'); if (n) n.click();
  }
  window.__seen = (window.__seen || '') + '\n' + seen.join('\n');
  return done;
};
true
'@
function Inject { Ev $runJs | Out-Null }
function Sess($sel) { Ev "window.__runSess($(Js $sel))" }
function Home { Ev "(function(){var h=document.querySelector('#app [data-act=home]');if(h)h.click();return 1})()" | Out-Null; Pump 50 }
function Backups { Ev "JSON.parse(localStorage.getItem('ciaobella.backups.v1')||'[]').map(b=>b.state.sessions).join(',')" }

if (-not $OnlyLate) {
# ===== 1 + 2: rotation, duplicate skip, restore =====
"--- 1/2 backups"
Load $base $null
Inject
$counts = @(); $doneAll = $true
for ($i = 1; $i -le 7; $i++) { $d = Sess '[data-act=verbs]'; if ($d -ne $true) { $doneAll = $false }; $counts += (Backups); Home; Pump 30 }
Chk '1a sessions finish' $doneAll ($counts -join ' / ')
$ord = Backups
Chk '1b rotation keeps 5, newest first' ($ord -eq '7,6,5,4,3') "sessions per slot: $ord"
$ts = Ev "JSON.parse(localStorage.getItem('ciaobella.backups.v1')).map(b=>b.t).join(',')"
$tl = $ts -split ','; $sorted = ($tl | Sort-Object -Descending) -join ','
Chk '1c timestamps descending' ($ts -eq $sorted) ''
# duplicate skip: restore slot 0 while state equals slot 0
Ev 'window.confirm=()=>true' | Out-Null
Ev "document.querySelector('[data-act=stats]').click()" | Out-Null; Pump 100
$items = Ev "document.querySelectorAll('.backup-item').length"
Ev "document.querySelectorAll('[data-act=restore]')[0].click()" | Out-Null; Pump 100
$afterDup = Backups
Chk '1d duplicate state skipped (restore slot0 = no new slot)' ($afterDup -eq '7,6,5,4,3' -and $items -eq 5) "UI items=$items after=$afterDup"
# restore slot 3 (sessions=4)
$slot3 = Ev "JSON.stringify(JSON.parse(localStorage.getItem('ciaobella.backups.v1'))[3])"
$s3 = $slot3 | ConvertFrom-Json
Ev "document.querySelectorAll('[data-act=restore]')[3].click()" | Out-Null; Pump 150
$cur = Ev "JSON.parse(localStorage.getItem('ciaobella.v1')).sessions"
$shownNow = Ev "localStorage.getItem('ciaobella.shown.v1')"
$msg = Ev "(document.querySelector('#impmsg')||{}).textContent"
$afterR = Backups
Chk '2a restore returns progress to slot state' ($cur -eq 4) "sessions now=$cur msg=$msg"
Chk '2b shown restored' (($shownNow | ConvertFrom-Json | ConvertTo-Json -Compress -Depth 6) -eq ($s3.shown | ConvertTo-Json -Compress -Depth 6)) 'shown.v1 equals slot shown'
Ev "document.querySelector('#langBtn').click()" | Out-Null; Pump 100
Ev "document.querySelector('[data-act=stats]')&&document.querySelector('[data-act=stats]').click()" | Out-Null
Ev "document.querySelectorAll('[data-act=restore]')[0].click()" | Out-Null; Pump 150
$afterR = Backups; $cur2 = Ev "JSON.parse(localStorage.getItem('ciaobella.v1')).sessions"
Chk '2c current (unsaved) state backed up before restore' ($afterR -eq '4,7,6,5,4' -and $cur2 -eq 7) "slots=$afterR (expect 4,7,6,5,4) sessions now=$cur2"
Chk '2d no console errors' ((Errs).Count -eq 0) (ErrTxt)

# ===== 3: merge idempotence =====
"--- 3 merge"
$real = 'C:\temp\ciaobella\wwwroot\content.json'
$rc = Get-Content $real -Raw -Encoding UTF8 | ConvertFrom-Json
$nP = @($rc.phrases).Count
Load $base '404'; $vBase = VCount
Load $base $null
$toast = Ev "(document.querySelector('.toast')||{}).textContent"
$v1 = VCount; $ls1 = Ev "localStorage.getItem('ciaobella.v1')+localStorage.getItem('ciaobella.shown.v1')"
$cache1 = Ev "(function(){var c=JSON.parse(localStorage.getItem('ciaobella.content.v1')||'null');return c?c.rev+' p='+c.phrases.length+' v='+c.verbs.length:'none'})()"
$addedV = $v1 - $vBase
Chk '3a first load merges + toast' ($toast -match "^$nP nieuwe zinnen en $addedV nieuwe werkwoorden toegevoegd") "toast='$toast' cache=$cache1 verbs $vBase->$v1"
Chk '3b progress untouched by merge' ($ls1 -eq ($PROFILE + $SHOWN0)) ''
# second page load, same storage (do NOT clear)
Mode $null; $script:events = @()
Cdp 'Page.navigate' @{ url = "$B/index.html" } | Out-Null; Pump 1800
$toast2 = Ev "(document.querySelector('.toast')||{}).textContent"; $v2 = VCount
Chk '3c reload: no toast, no double add' ((-not $toast2) -and $v2 -eq $v1) "toast='$toast2' verbs=$v2"
$req = (Get-Content "$TD\.reqlog" | Where-Object { $_ -eq '/content.json' }).Count
Chk '3d reload still fetches (revalidate) but skips merge on same rev' ($req -ge 2) "content.json requests=$req"
# rev bump, same items -> nothing new
$o = $rc | ConvertTo-Json -Depth 8 -Compress | ConvertFrom-Json; $o.rev = '2026-12-13'
$m1 = WriteFx 'rev-bump.json' $o; Mode $m1
Cdp 'Page.navigate' @{ url = "$B/index.html" } | Out-Null; Pump 1800
$toast3 = Ev "(document.querySelector('.toast')||{}).textContent"; $v3 = VCount
$cr = Ev "JSON.parse(localStorage.getItem('ciaobella.content.v1')).rev"
Chk '3e rev bump same items: nothing added twice' ((-not $toast3) -and $v3 -eq $v1 -and $cr -eq '2026-12-13') "toast='$toast3' verbs=$v3 cacheRev=$cr"
# rev bump + one new phrase + one new verb
$o.rev = '2026-12-14'
$o.phrases = @($o.phrases) + [pscustomobject]@{ id = 10999; level = 'B2'; focus = 'food'; it = 'Prova nuova.'; en = 'New test.'; nl = 'Nieuwe test.'; note = 'n'; noteNl = 'n' }
$o.verbs = @($o.verbs) + [pscustomobject]@{ inf = 'zorbare'; en = 'to zorb'; nl = 'zorben'; level = 'B2' }
$m2 = WriteFx 'rev-new.json' $o; Mode $m2
Cdp 'Page.navigate' @{ url = "$B/index.html" } | Out-Null; Pump 1800
$toast4 = Ev "(document.querySelector('.toast')||{}).textContent"; $v4 = VCount
Chk '3f incremental update adds only new items' ($toast4 -match '^1 nieuwe zin en 1 nieuwe werkwoord toegevoegd' -and $v4 -eq $v1 + 1) "toast='$toast4' verbs=$v4"
$ls4 = Ev "localStorage.getItem('ciaobella.v1')+localStorage.getItem('ciaobella.shown.v1')"
Chk '3g progress untouched after all merges' ($ls4 -eq ($PROFILE + $SHOWN0)) ''
Chk '3h no console errors' ((Errs).Count -eq 0) (ErrTxt)
Mode $null

# ===== 4: hostile content =====
"--- 4 hostile"
$focs = (Ev 'Object.keys(FOCUSES).join(",")') -split ','
$seedIds = (Ev 'SEED_PHRASES.map(p=>p.id).join(",")') -split ','
$shownAll = @{}; foreach ($i in $seedIds) { $shownAll["p:$i"] = @{ times = 1; wrong = 0; last = '2026-12-01T10:00:00.000Z' } }
$ls4h = @{ 'ciaobella.v1' = $PROFILE; 'ciaobella.shown.v1' = (ConvertTo-Json $shownAll -Compress) }
$good = [pscustomobject]@{ id = 10501; level = 'B2'; focus = 'food'; it = 'Ok.'; en = 'Ok.'; nl = 'Ok.'; note = 'n' }
function Wrap($ph, $vb, $v = 1, $rev = '2026-12-20') { [pscustomobject]@{ app = 'ciaobella-content'; v = $v; rev = $rev; phrases = @($ph); verbs = @($vb) } }
$cases = [ordered]@{}
$cases['bad-json'] = @{ file = (WriteFx 'bad.json' '{"app":"ciaobella-content","v":1,' -raw); cache = 'none' }
$cases['v2'] = @{ file = (WriteFx 'v2.json' (Wrap $good @() 2)); cache = 'none' }
$cases['id<10000'] = @{ file = (WriteFx 'lowid.json' (Wrap @([pscustomobject]@{ id = 9999; level = 'B2'; focus = 'food'; it = 'a'; en = 'a'; nl = 'a'; note = 'n' }, [pscustomobject]@{ id = 5; level = 'B2'; focus = 'food'; it = 'a'; en = 'a'; nl = 'a'; note = 'n' }) @())); cache = 'none' }
$cases['bad-inf'] = @{ file = (WriteFx 'badinf.json' (Wrap @() @('Zorbare', 'zorb<b>are', 'zorbo', 'a b are', 'zorbare1', 'x;DROP', '') | ForEach-Object { [pscustomobject]@{ inf = $_; en = 'x'; nl = 'x'; level = 'B2' } })); cache = 'none' }
$cases['mixed'] = @{ file = (WriteFx 'mixed.json' (Wrap @($good, [pscustomobject]@{ id = 9999; level = 'B2'; focus = 'food'; it = 'a'; en = 'a'; nl = 'a'; note = 'n' }, [pscustomobject]@{ id = '10003'; level = 'B2'; focus = 'food'; it = 'a'; en = 'a'; nl = 'a'; note = 'n' }, [pscustomobject]@{ id = 10004; level = 'C1'; focus = 'food'; it = 'a'; en = 'a'; nl = 'a'; note = 'n' }, [pscustomobject]@{ id = 10005; level = 'B2'; focus = '__proto__'; it = 'a'; en = 'a'; nl = 'a'; note = 'n' }, [pscustomobject]@{ id = 10006; level = 'B2'; focus = 'food'; it = 'a'; en = 'a'; nl = 'a' }, [pscustomobject]@{ id = 10501; level = 'B2'; focus = 'food'; it = 'dup'; en = 'a'; nl = 'a'; note = 'n' }) @([pscustomobject]@{ inf = 'zorbare'; en = 'x'; nl = 'x'; level = 'B2' }, [pscustomobject]@{ inf = 'Zorbare'; en = 'x'; nl = 'x'; level = 'B2' }, [pscustomobject]@{ inf = 'zorbare'; en = 'dup'; nl = 'x'; level = 'B2' }))); cache = 'p=1 v=1' }
$many = 1..2001 | ForEach-Object { [pscustomobject]@{ id = 20000 + $_; level = 'B2'; focus = 'food'; it = "Frase $_."; en = 'a'; nl = 'a'; note = 'n' } }
$cases['>2000 items'] = @{ file = (WriteFx 'many.json' (Wrap $many @())); cache = 'none' }
$pad = Wrap $good @(); $pad | Add-Member pad ('x' * 600000)
$cases['>500KB'] = @{ file = (WriteFx 'big.json' $pad); cache = 'none' }
foreach ($k in $cases.Keys) {
  Load $ls4h $cases[$k].file
  $bt = Booted; $c = Ev "(function(){var c=JSON.parse(localStorage.getItem('ciaobella.content.v1')||'null');return c?'p='+c.phrases.length+' v='+c.verbs.length:'none'})()"
  $tt = Ev "(document.querySelector('.toast')||{}).textContent"
  $ok = ($bt -eq $true) -and ($c -eq $cases[$k].cache) -and ((Errs | Where-Object { $_.method -eq 'Runtime.exceptionThrown' }).Count -eq 0)
  Chk "4 $k" $ok "boots=$bt cache=$c (expected $($cases[$k].cache)) toast='$tt' $(ErrTxt)"
}
# 2000 exactly allowed? boundary
$edge2000 = 1..2000 | ForEach-Object { [pscustomobject]@{ id = 20000 + $_; level = 'B2'; focus = 'food'; it = "Frase $_."; en = 'a'; nl = 'a'; note = 'n' } }
Load $ls4h (WriteFx 'e2000.json' (Wrap $edge2000 @()))
$c = Ev "(function(){var c=JSON.parse(localStorage.getItem('ciaobella.content.v1')||'null');return c?'p='+c.phrases.length:'none'})()"
Chk '4 boundary 2000 items accepted' ($c -eq 'p=2000') $c
# poisoned cache
$poison = '{"app":"ciaobella-content","v":1,"rev":"2026-01-01","phrases":[{"id":3,"level":"B2","focus":"food","it":"<img src=x onerror=window.__xss=9>","en":"a","nl":"a","note":"n"}],"verbs":[{"inf":"<b>are","en":"a","nl":"a","level":"B2"}]}'
Load @{ 'ciaobella.v1' = $PROFILE; 'ciaobella.content.v1' = $poison } '404'
Chk '4 poisoned cache ignored, app boots' ((Booted) -eq $true -and (Ev 'window.__xss') -eq $null) (ErrTxt)
# XSS
$xp = @(); $n = 10100
foreach ($lv in 'A1', 'A2', 'B1', 'B2') { foreach ($f in $focs) { foreach ($j in 1..2) { $n++
  $xp += [pscustomobject]@{ id = $n; level = $lv; focus = $f; it = '<img src=x onerror=window.__xss=1>'; en = '<img src=x onerror=window.__xss=2>'; nl = '"><svg onload=window.__xss=3>'; alt = '<script>window.__xss=4</script>'; note = '<script>window.__xss=5</script>&amp;'; noteNl = "<b onmouseover=window.__xss=6>'x" } } } }
$xv = 1..40 | ForEach-Object { [pscustomobject]@{ inf = 'zorba' + [char](96 + ($_ % 26 + 1)) + [char](96 + ([int]($_ / 26) + 1)) + 'are'; en = '<img src=x onerror=window.__xss=7>'; nl = '"><img src=x onerror=window.__xss=8>'; level = 'B2'; pp = 'x'; forms = [pscustomobject]@{ presente = '<img>,a,b,c,d,e' } } }
Load $ls4h (WriteFx 'xss.json' (Wrap $xp $xv))
Inject
$cacheX = Ev "(function(){var c=JSON.parse(localStorage.getItem('ciaobella.content.v1')||'null');return c?'p='+c.phrases.length+' v='+c.verbs.length:'none'})()"
$bad = 0; $allDone = $true
foreach ($i in 1..5) { if ((Sess '[data-act=daily]') -ne $true) { $allDone = $false }; Home }
foreach ($i in 1..10) { if ((Sess '[data-act=verbs]') -ne $true) { $allDone = $false }; Home }
$xss = Ev 'window.__xss'; $badN = Ev 'window.__bad'; $seenLit = Ev "(window.__seen.match(/<img src=x|<script>|<svg onload/g)||[]).length"
$exc = (Errs | Where-Object { $_.method -eq 'Runtime.exceptionThrown' }).Count
Chk '4 XSS: nothing executes' ($null -eq $xss) "window.__xss=$xss cache=$cacheX"
Chk '4 XSS: no injected elements in #app' ($badN -eq 0) "injected img/script/on* nodes=$badN"
Chk '4 XSS: payloads displayed as literal text (proves render + escaping)' ($seenLit -gt 0) "literal occurrences=$seenLit (sessions all finished: $allDone)"
Chk '4 XSS: no exceptions' ($exc -eq 0) (ErrTxt)

# ===== 5: offline / 404 =====
"--- 5 offline"
Load $base '404'
$e5a = ErrTxt
Chk '5a 404 content, no cache: boots on seed' ((Booted) -eq $true -and -not (Errs | Where-Object { $_.method -ne 'Log.entryAdded' })) "console: $e5a"
Load $base $null; $vWith = VCount
Load @{ 'ciaobella.v1' = $PROFILE; 'ciaobella.content.v1' = (Ev "localStorage.getItem('ciaobella.content.v1')") } 'abort'
$vOff = VCount; $e5b = ErrTxt
Chk '5b connection aborted, cache used' ((Booted) -eq $true -and $vOff -eq $vWith -and -not (Errs | Where-Object { $_.method -eq 'Runtime.exceptionThrown' })) "verbs cache=$vOff expected=$vWith console: $e5b"
Mode $null

}
# ===== 6: quota =====
"--- 6 quota"
Cdp 'Page.addScriptToEvaluateOnNewDocument' @{ source = "(function(){var q=localStorage.getItem('__q');if(!q)return;var o=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='__q')return o.call(this,k,v);if(q==='1'||(q==='p'&&k==='ciaobella.backups.v1'&&String(v).length>6000))throw new DOMException('quota','QuotaExceededError');return o.call(this,k,v)}})()" } | Out-Null
foreach ($qm in '1', 'p') {
  Load (@{ '__q' = $qm } + $base) $null
  Inject
  $d = $true; $rets = @(); foreach ($i in 1..3) { $r = Sess '[data-act=verbs]'; $rets += "$r"; if ($r -ne $true) { $d = $false }; Home }
  Ev "document.querySelector('[data-act=stats]').click()" | Out-Null; Pump 100
  $stats = Ev "!!document.querySelector('.backup-list, #app .card')"
  $ex = (Errs | Where-Object { $_.method -eq 'Runtime.exceptionThrown' }).Count
  $bk = Ev "(localStorage.getItem('ciaobella.backups.v1')||'').length"
  $tq = Ev "(document.querySelector('.toast')||{}).textContent"
  Chk "6 quota mode '$qm': sessions finish, no throw" ($d -and $ex -eq 0 -and $stats) "rets=$($rets -join '/') h1=$(Ev 'document.querySelector(`"#app h1`").textContent') d=$d stats=$stats exceptions=$ex backupsLen=$bk toast='$tq' $(ErrTxt)"
}

# ===== 7: toast + layout =====
"--- 7 toast/layout"
foreach ($dark in $false, $true) {
  $t = $(if ($dark) { 'dark' } else { 'light' })
  Viewport 360 $dark
  Mode $null
  Cdp 'Page.navigate' @{ url = "$B/manifest.webmanifest" } | Out-Null; Pump 300
  Ev 'localStorage.clear()' | Out-Null
  Ev "localStorage.setItem('ciaobella.v1',$(Js $PROFILE));localStorage.setItem('ciaobella.theme','$t')" | Out-Null
  Ev "window.__log=[]" | Out-Null
  Cdp 'Page.navigate' @{ url = "$B/index.html" } | Out-Null
  $seq = @(); $sw = [Diagnostics.Stopwatch]::StartNew(); $found = $false; $showAt = -1
  while ($sw.ElapsedMilliseconds -lt 4000) {
    $st = Ev "(function(){var e=document.querySelector('.toast');return e?(e.classList.contains('show')?'show':'hidden'):'none'})()"
    if ($seq.Count -eq 0 -or $seq[-1] -ne $st) { $seq += $st; if ($st -eq 'show' -and $showAt -lt 0) { $showAt = $sw.ElapsedMilliseconds } }
    if ($st -eq 'show') { $found = $true; break }
    Start-Sleep -Milliseconds 25
  }
  $found = $found -or ($seq -contains 'show')
  Pump 400
  $geo = Ev "(function(){var e=document.querySelector('.toast'),t=document.querySelector('.tabbar');if(!e)return null;var a=e.getBoundingClientRect(),b=t?t.getBoundingClientRect():null;return JSON.stringify({tb:a.bottom,tt:a.top,l:a.left,r:a.right,tabTop:b&&b.top,vw:innerWidth,vh:innerHeight,op:getComputedStyle(e).opacity,txt:e.textContent})})()"
  Shot "toast-$t"
  $g = $geo | ConvertFrom-Json
  Chk "7a toast shows ($t) in real time" ($found) "sequence: $($seq -join '>') showAt=${showAt}ms"
  Chk "7b toast above tab bar & inside 360px viewport ($t)" ($g -and $g.tb -le $g.tabTop -and $g.l -ge 0 -and $g.r -le $g.vw) $geo
  # dismiss
  Ev "document.querySelector('.toast-close').click()" | Out-Null
  $cl = Ev "document.querySelector('.toast')?document.querySelector('.toast').classList.contains('show'):'gone'"
  Start-Sleep -Milliseconds 700
  $gone = Ev '!document.querySelector(".toast")'
  Chk "7c toast dismissible ($t)" ($cl -eq $false -and $gone) "show after click=$cl removed=$gone"
}
# auto dismiss
Viewport 360 $false; Load $base $null 1500
$present = Ev "!!document.querySelector('.toast.show')"; Start-Sleep -Seconds 11; $after = Ev "!!document.querySelector('.toast')"
Chk '7d toast auto-dismisses after ~10s' ($present -eq $true -and $after -eq $false) "visible=$present afterwards present=$after"
# backups readable at 360
$bk5 = 1..5 | ForEach-Object { @{ t = (Get-Date).AddDays(-$_).ToUniversalTime().ToString('o'); state = @{ profile = @{ level = 'B2'; focus = 'food'; lang = 'nl' }; queue = @(); streak = 1; last = $null; sessions = 12 - $_ }; shown = @{} } }
foreach ($dark in $false, $true) {
  $t = $(if ($dark) { 'dark' } else { 'light' }); Viewport 360 $dark
  $lsb = @{ 'ciaobella.v1' = $PROFILE; 'ciaobella.theme' = $t; 'ciaobella.backups.v1' = (ConvertTo-Json @($bk5) -Depth 6 -Compress) }
  Load $lsb '404' 1500
  Ev "document.querySelector('[data-act=stats]').click()" | Out-Null; Pump 1200
  Ev "document.querySelector('.backup-list').scrollIntoView()" | Out-Null; Pump 200
  Shot "backups-$t"
  $m = Ev "(function(){var o=[];document.querySelectorAll('.backup-item').forEach(function(li){var r=li.getBoundingClientRect(),b=li.querySelector('button').getBoundingClientRect();o.push({l:r.left,r:r.right,bl:b.left,br:b.right,bh:b.height,txt:li.querySelector('.backup-meta').textContent})});return JSON.stringify({o:o,hs:document.documentElement.scrollWidth,vw:innerWidth})})()" | ConvertFrom-Json
  $fit = $m.hs -le $m.vw -and -not ($m.o | Where-Object { $_.r -gt $m.vw + 0.5 -or $_.br -gt $m.vw + 0.5 -or $_.l -lt 0 })
  Chk "7e backup list fits 360px ($t), no h-scroll" ($fit -and $m.o.Count -eq 5) "items=$($m.o.Count) scrollW=$($m.hs) sample='$($m.o[0].txt)' btnH=$($m.o[0].bh)"
}

# ===== 8: regression =====
"--- 8 regression"
Viewport 412 $false; Load $null $null
Inject
Ev "document.querySelector('[data-act=ob-level][data-v=A1]').click()" | Out-Null
Ev "document.querySelector('[data-act=ob-focus][data-v=chat]').click()" | Out-Null
Ev "document.querySelector('[data-act=ob-start]').click()" | Out-Null; Pump 150
$hm = Ev "document.querySelector('#app h1').textContent"; $prof = Ev "localStorage.getItem('ciaobella.v1')"
Chk '8a onboarding -> home, profile saved' ($hm -match 'Ciao|Brava' -and $prof -match '"level":"A1"') "h1=$hm"
$cids = @($rc.phrases | ForEach-Object { $_.it }) ; $cinf = @($rc.verbs | ForEach-Object { $_.inf })
$ok = $true; foreach ($i in 1..14) { if ((Sess '[data-act=daily]') -ne $true) { $ok = $false }; Home }
Chk '8b phrase (daily) sessions complete' $ok ''
$verbOk = $true; foreach ($i in 1..14) { if ((Sess '[data-act=verbs]') -ne $true) { $verbOk = $false }; Home }
Chk '8c verb sessions complete' $verbOk ''
$seen = Ev 'window.__seen'
$hitP = @($cids | Where-Object { $seen.Contains($_) }).Count; $hitV = @($cinf | Where-Object { $seen -match "\b$_\b" }).Count
$undef = [regex]::Matches($seen, 'undefined|\bnull\b|\[object|NaN').Count
Chk '8d new content (ids>=10000) appears in sessions' ($hitP -gt 0 -and $hitV -gt 0) "distinct new phrases shown=$hitP/$nP, new verbs shown=$hitV/$($cinf.Count)"
Chk '8e no undefined/null/NaN text' ($undef -eq 0) "occurrences=$undef"
# render every content phrase: lesson check for items >=10000 in a profile per level
$undefAll = 0; $allSeen = ''
foreach ($lv in 'A1', 'A2', 'B1', 'B2') { foreach ($f in $focs) {
  $sh = @{}; foreach ($i in $seedIds) { $sh["p:$i"] = @{ times = 5; wrong = 0; last = '2026-12-01T10:00:00.000Z' } }
  $pf = "{`"profile`":{`"level`":`"$lv`",`"focus`":`"$f`",`"lang`":`"nl`"},`"queue`":[],`"streak`":0,`"last`":null}"
  Load @{ 'ciaobella.v1' = $pf; 'ciaobella.shown.v1' = (ConvertTo-Json $sh -Compress) } $null 900
  Inject
  foreach ($k in 1..3) { Sess '[data-act=daily]' | Out-Null; Home }
  $s = Ev 'window.__seen'; $allSeen += $s; $undefAll += [regex]::Matches($s, 'undefined|\bnull\b|\[object|NaN').Count
} }
$hitP2 = @($rc.phrases | Where-Object { $allSeen.Contains($_.it) }); $hitN = @($hitP2 | Where-Object { $allSeen.Contains($_.nl) -or $allSeen.Contains($_.en) }).Count
Chk '8f2 new phrases (ids>=10000) render with translation' ($hitP2.Count -ge 10 -and $hitN -eq $hitP2.Count) "distinct content phrases seen=$($hitP2.Count)/$(@($rc.phrases).Count) with translation=$hitN ids=$(($hitP2 | Select-Object -First 6 | ForEach-Object { $_.id }) -join ',')"
Chk '8f every level/focus daily session (unseen-new-content first) has no undefined' ($undefAll -eq 0) "occurrences=$undefAll"
Chk '8g no exceptions overall in last load' ((Errs | Where-Object { $_.method -eq 'Runtime.exceptionThrown' }).Count -eq 0) (ErrTxt)

"`n===== SUMMARY ====="
$script:res
Stop-Process -Id $proc.Id -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object CommandLine -like '*tests\.prof*' | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
Stop-Process -Id $srv.Id -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object CommandLine -like '*serve-content.ps1*' | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }






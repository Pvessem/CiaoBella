# Static server for wwwroot. /content.json can be overridden per request via tests\.mode (a file path, or "404").
# Also logs every request path to tests\.reqlog.
param([int]$Port = 8791, [string]$Root = 'C:\temp\ciaobella\wwwroot')
$mode = Join-Path $PSScriptRoot '.mode'; $log = Join-Path $PSScriptRoot '.reqlog'
$l = New-Object Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'application/javascript; charset=utf-8'; '.css' = 'text/css'; '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'; '.webmanifest' = 'application/manifest+json' }
while ($l.IsListening) {
  $c = $l.GetContext()
  $path = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath)
  Add-Content $log $path
  $p = Join-Path $Root ($path.TrimStart('/').Replace('/', '\'))
  if ($path -eq '/' ) { $p = Join-Path $Root 'index.html' }
  if ($path -eq '/content.json' -and (Test-Path $mode)) {
    $m = (Get-Content $mode -Raw).Trim()
    if ($m -eq '404') { $c.Response.StatusCode = 404; $c.Response.Close(); continue }
    if ($m -eq 'abort') { $c.Response.Abort(); continue }
    $p = $m
  }
  if (Test-Path $p -PathType Leaf) {
    $b = [IO.File]::ReadAllBytes($p)
    $c.Response.ContentType = $types[[IO.Path]::GetExtension($p)]
    $c.Response.ContentLength64 = $b.Length
    $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}

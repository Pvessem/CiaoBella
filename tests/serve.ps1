param([int]$Port = 8765, [string]$Root = 'C:\temp\ciaobella')
$l = New-Object Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
$l.Start()
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'application/javascript; charset=utf-8'; '.css' = 'text/css'; '.json' = 'application/json; charset=utf-8' }
while ($l.IsListening) {
  $c = $l.GetContext()
  $p = Join-Path $Root ([Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/').Replace('/', '\'))
  if (Test-Path $p -PathType Leaf) {
    $b = [IO.File]::ReadAllBytes($p)
    $c.Response.ContentType = $types[[IO.Path]::GetExtension($p)]
    $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}

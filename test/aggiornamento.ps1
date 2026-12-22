# Una copia vecchia deve scaricare da sola la release appena pubblicata e ripartire con i dati intatti.
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PWD 'vecchia\ChecklistTracciabilita.exe'
$want = (Get-FileHash 'nuova\ChecklistTracciabilita.exe').Hash
New-Item -ItemType Directory -Force 'vecchia\dati' | Out-Null
$done = $false
foreach ($try in 1..5) {   # GitHub può metterci un attimo a mostrare la release
  $p = Start-Process $exe -PassThru
  foreach ($i in 1..60) {
    Start-Sleep 1
    $saved = Test-Path 'vecchia\dati\checklists\*.json'
    if ($saved -and (Test-Path $exe) -and (Get-FileHash $exe -ErrorAction SilentlyContinue).Hash -eq $want) { $done = $true; break }
  }
  $p.Refresh(); $p.CloseMainWindow() | Out-Null
  if (-not $p.WaitForExit(15000)) { $p.Kill() }
  if ($done) { break }
}
if (-not $done) { throw 'La copia vecchia non si è aggiornata' }
Write-Host 'Aggiornamento scaricato e installato'

$hash = { (Get-ChildItem 'vecchia\dati\checklists\*.json' | Sort-Object Name | ForEach-Object { $_.Name + (Get-FileHash $_).Hash }) -join ' ' }
$before = & $hash
$p = Start-Process $exe -PassThru
Start-Sleep 15
$p.Refresh()
if ($p.HasExited -or -not $p.MainWindowTitle) { throw 'La versione aggiornata non si apre' }
if (Test-Path "$exe.old") { throw 'La copia precedente non è stata tolta' }
$after = & $hash
if (-not $before -or $after -ne $before) { throw "Dati cambiati: '$before', poi '$after'" }
$p.CloseMainWindow() | Out-Null
Write-Host 'La versione aggiornata si apre e i dati ci sono ancora'

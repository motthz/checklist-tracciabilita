# Prova su Windows vero: controllo di Defender, apertura della finestra, salvataggio dei dati.
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PWD 'ChecklistTracciabilita.exe'

$mp = Get-ChildItem "$env:ProgramData\Microsoft\Windows Defender\Platform\*\MpCmdRun.exe" -ErrorAction SilentlyContinue | Select-Object -Last 1
if (-not $mp) { $mp = Get-Item "$env:ProgramFiles\Windows Defender\MpCmdRun.exe" -ErrorAction SilentlyContinue }
if ($mp) {
  $out = & $mp.FullName -Scan -ScanType 3 -File $exe -DisableRemediation 2>&1 | Out-String
  $code = $LASTEXITCODE
  Write-Host "Defender (codice $code): $out"
  if ($code -eq 2 -and $out -match 'Threat') { throw 'Defender segnala il programma' }
  if ($code -ne 0) { Write-Host '::warning::Controllo di Defender non eseguito su questa macchina' }
} else { Write-Host '::warning::Defender non presente su questa macchina' }

$dir = Join-Path $PWD 'prova'
New-Item -ItemType Directory -Force "$dir\dati" | Out-Null
Copy-Item $exe $dir
$p = Start-Process "$dir\ChecklistTracciabilita.exe" -PassThru
$ok = $false
foreach ($i in 1..60) {
  Start-Sleep 1
  $p.Refresh()
  if ($p.HasExited) { throw "Il programma si è chiuso da solo (codice $($p.ExitCode))" }
  # La pagina salva la prima checklist solo se la finestra si è aperta davvero.
  if ((Test-Path "$dir\dati\checklists\*.json") -and $p.MainWindowTitle) { $ok = $true; break }
}
Start-Sleep 3
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$img = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($img).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$img.Save("$PWD\schermata.png")
$web = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'").Count
Write-Host "Finestra: '$($p.MainWindowTitle)', processi WebView2: $web"
if (-not $ok) { throw 'La finestra non si è aperta' }
if (-not $web) { throw 'La finestra non usa WebView2' }
$p.CloseMainWindow() | Out-Null
if (-not $p.WaitForExit(15000)) { $p.Kill(); throw 'Il programma non si chiude' }
Write-Host 'Tutto bene'

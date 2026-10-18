param([switch]$NoLaunch)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$tizen = 'C:\tizen-studio\tools\ide\bin\tizen.bat'
$sdb = 'C:\tizen-studio\tools\sdb.exe'
$target = '192.168.1.128:26101'
$appId = 'PanelTV001.Panel'
$outDir = Join-Path $root 'out'
$wgt = Join-Path $outDir 'PanelTV.wgt'

function Fail($msg) { Write-Host "ERROR: $msg"; exit 1 }

function Run($label, $exe, $argList, $okPattern) {
    Write-Host "== $label"
    $out = & $exe @argList 2>&1 | Out-String
    Write-Host $out
    if ($LASTEXITCODE -ne 0) { Fail "$label fallo (exit $LASTEXITCODE)" }
    if ($okPattern -and ($out -notmatch $okPattern)) { Fail "${label}: no se encontro '$okPattern' en la salida" }
}

if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
if (Test-Path $wgt) { Remove-Item $wgt -Force }

# Juegos recientes de PSN (en el PC: la TV no puede pedir tokens a Sony). Si falla, se
# empaquetan los anteriores y el despliegue sigue.
Write-Host '== psn-setup'
& node (Join-Path $PSScriptRoot 'psn-setup.js') --deploy 2>&1 | ForEach-Object { Write-Host $_ }
if ($LASTEXITCODE -ne 0) { Write-Host "AVISO: psn-setup fallo (exit $LASTEXITCODE); se usan los juegos anteriores" }
Run 'build-config' 'node' @((Join-Path $PSScriptRoot 'build-config.js')) 'config.local.js generado'
Run 'sdb connect' $sdb @('connect', '192.168.1.128') 'connected'
Run 'package' $tizen @('package', '-t', 'wgt', '-s', 'panel-tv', '-o', $outDir, '--', (Join-Path $root 'app')) 'Package File Location'

# tizen package nombra el wgt segun el <name>: normalizar a PanelTV.wgt
if (-not (Test-Path $wgt)) {
    $found = Get-ChildItem $outDir -Filter *.wgt | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $found) { Fail 'no se genero ningun .wgt' }
    Move-Item $found.FullName $wgt -Force
}

Run 'install' $tizen @('install', '-n', $wgt, '-s', $target) 'successfully installed'
if (-not $NoLaunch) {
    Run 'launch' $sdb @('-s', $target, 'shell', '0', 'execute', $appId) 'successfully launched'
}
Write-Host 'DEPLOY OK'
exit 0

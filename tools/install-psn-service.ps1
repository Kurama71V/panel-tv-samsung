# Instala (o desinstala con -Uninstall) el servicio PSN del PC. PowerShell 5.1.
#  - Tarea programada del usuario actual, al iniciar sesion, "PanelTV PSN": node tools\psn-service.js oculto.
#  - Regla de firewall de entrada "PanelTV PSN 8766" (TCP 8766, perfil Private). Requiere administrador:
#    el script se relanza elevado (UAC) solo para ese paso.
param([switch]$Uninstall, [switch]$FirewallOnly)
$ErrorActionPreference = 'Stop'
$taskName = 'PanelTV PSN'
$ruleName = 'PanelTV PSN 8766'
$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $PSScriptRoot 'psn-service.js'

function Test-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Set-Firewall([bool]$remove) {
    # Paso que necesita administrador (se ejecuta elevado).
    Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    if (-not $remove) {
        New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8766 -Profile Private | Out-Null
    }
}

if ($FirewallOnly) {
    Set-Firewall ([bool]$Uninstall)
    exit 0
}

# Stop-ScheduledTask para el proceso de la tarea pero no siempre el node hijo: matar el node que escucha en 8766.
function Stop-PsnNode {
    $conns = @(Get-NetTCPConnection -LocalPort 8766 -State Listen -ErrorAction SilentlyContinue)
    foreach ($c in $conns) {
        $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
        if ($p -and $p.ProcessName -eq 'node') {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            Write-Host "Proceso node $($p.Id) en :8766 detenido."
        }
    }
    for ($i = 0; $i -lt 20; $i++) {
        if (-not (Get-NetTCPConnection -LocalPort 8766 -State Listen -ErrorAction SilentlyContinue)) { return }
        Start-Sleep -Milliseconds 250
    }
    Write-Host 'AVISO: el puerto 8766 sigue ocupado.'
}

if ($Uninstall) {
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Stop-PsnNode
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Tarea '$taskName' eliminada."
} else {
    $node = (Get-Command node -ErrorAction Stop).Source
    # conhost --headless: sin ventana. (powershell -WindowStyle Hidden no sirve en Windows 11: Windows
    # Terminal lo ignora y la ventana se queda abierta en la barra de tareas mientras node vive.)
    $action = New-ScheduledTaskAction -Execute 'conhost.exe' `
        -Argument ("--headless `"$node`" `"$script`"") -WorkingDirectory $root
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) -StartWhenAvailable
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Stop-PsnNode
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Write-Host "Tarea '$taskName' registrada y arrancada."
}

# Firewall
$exists = [bool](Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)
$need = if ($Uninstall) { $exists } else { -not $exists }
if (-not $need) {
    Write-Host "Regla de firewall '$ruleName': sin cambios."
    exit 0
}
if (Test-Admin) {
    Set-Firewall ([bool]$Uninstall)
} else {
    Write-Host 'Se necesitan permisos de administrador para el firewall: acepta el aviso UAC...'
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'), '-FirewallOnly')
    if ($Uninstall) { $argList += '-Uninstall' }
    try {
        $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList $argList
    } catch {
        Write-Host "ERROR: no se pudo elevar ($($_.Exception.Message))."
        Write-Host "Ejecuta en una PowerShell de administrador:  powershell -File `"$PSCommandPath`" -FirewallOnly" $(if ($Uninstall) { '-Uninstall' })
        exit 1
    }
}
$now = [bool](Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)
if ($now -eq $Uninstall) {
    Write-Host "ERROR: la regla de firewall no quedo en el estado esperado. Ejecuta en PowerShell de administrador:  powershell -File `"$PSCommandPath`" -FirewallOnly" $(if ($Uninstall) { '-Uninstall' })
    exit 1
}
Write-Host "Regla de firewall '$ruleName': $(if ($Uninstall) { 'eliminada' } else { 'creada (Private, TCP 8766)' })."

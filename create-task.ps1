# Script para crear la tarea programada BotUNI-Forms
# Debe ejecutarse como Administrador

$taskName = "BotUNI-Forms"
$batPath = "c:\Users\JEANPAUL\OneDrive\Escritorio\bot-uni\run-bot.bat"
$workDir = "c:\Users\JEANPAUL\OneDrive\Escritorio\bot-uni"

# Eliminar tarea si ya existe
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host "Tarea anterior eliminada." -ForegroundColor Yellow
}

# Crear la accion
$action = New-ScheduledTaskAction -Execute $batPath -WorkingDirectory $workDir

# Trigger: Lunes a Viernes a las 6:58 PM
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At "18:58"

# Configuracion
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -WakeToRun `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1)

# Principal: ejecutar con el usuario actual, logueado
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest

# Registrar la tarea
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description "Bot Francotirador UNI - Despierta la laptop y envia formulario Google Forms automaticamente"

Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "  TAREA CREADA EXITOSAMENTE!" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "Nombre: $taskName"
Write-Host "Hora: 6:58 PM (Lunes a Viernes)"
Write-Host "Despertar laptop: SI"
Write-Host ""
Write-Host "Verificando..."
Get-ScheduledTask -TaskName $taskName | Format-List TaskName, State, Description

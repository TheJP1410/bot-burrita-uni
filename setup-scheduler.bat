@echo off
echo ============================================
echo   Instalador del Bot UNI (Requiere Admin)
echo ============================================
echo.

:: Check for Administrator privileges
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Solicitando permisos de administrador...
    echo [INFO] Por favor, acepta la ventana que aparecera.
    powershell -Command "Start-Process cmd -ArgumentList '/c \"%~dpnx0\"' -Verb RunAs"
    exit /b
)

:: Ya somos admin, ejecutar el script de PowerShell
echo [INFO] Permisos de administrador confirmados.
echo [INFO] Creando la tarea programada...
echo.

powershell -ExecutionPolicy Bypass -File "%~dp0create-task.ps1"

echo.
pause

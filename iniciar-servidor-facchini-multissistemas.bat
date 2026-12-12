@echo off
setlocal EnableExtensions

cd /d "%~dp0"

rem ==================================================================
rem FACCHINI - INICIADOR GENERICO DE SISTEMAS
rem
rem IP corporativo fixo:
rem   172.16.113.47
rem
rem Mapeamento fixo por pasta:
rem
rem   facchini-portal-engenharia-processos   -> 8000
rem   facchini-guia-de-diagnostico           -> 8001
rem   facchini-solicitacao-de-retrabalho     -> 8002
rem   facchini-eficiencia                     -> 8003
rem   facchini-processo-financiamento         -> 8004
rem   facchini-melhoria-continua              -> 8005
rem
rem Estrategia:
rem - O mesmo BAT pode ser copiado para qualquer uma das pastas acima.
rem - A porta e definida exclusivamente pelo nome da pasta.
rem - Nao altera Firewall.
rem - Publica em 0.0.0.0 para permitir acesso pela rede.
rem - Se existir portal_server.py, usa esse backend.
rem - Caso contrario, usa Python http.server.
rem ==================================================================

set "PORTAL_IP=172.16.113.47"
set "PORTAL_PORT="
set "SYSTEM_NAME="
set "SERVER_MODE=STATIC"

for %%I in ("%CD%") do set "SYSTEM_NAME=%%~nxI"

if /I "%SYSTEM_NAME%"=="facchini-portal-engenharia-processos" set "PORTAL_PORT=8000"
if /I "%SYSTEM_NAME%"=="facchini-guia-de-diagnostico" set "PORTAL_PORT=8001"
if /I "%SYSTEM_NAME%"=="facchini-solicitacao-de-retrabalho" set "PORTAL_PORT=8002"
if /I "%SYSTEM_NAME%"=="facchini-eficiencia" set "PORTAL_PORT=8003"
if /I "%SYSTEM_NAME%"=="facchini-processo-financiamento" set "PORTAL_PORT=8004"
if /I "%SYSTEM_NAME%"=="facchini-melhoria-continua" set "PORTAL_PORT=8005"

if not defined PORTAL_PORT goto ERROR_FOLDER

set "PORTAL_URL=http://%PORTAL_IP%:%PORTAL_PORT%/"
set "LOCAL_URL=http://127.0.0.1:%PORTAL_PORT%/"

title FACCHINI - %SYSTEM_NAME%

cls

echo.
echo ================================================================
echo   FACCHINI - INICIADOR DE SISTEMA
echo ================================================================
echo.
echo   Sistema            : %SYSTEM_NAME%
echo   Pasta              : %CD%
echo   IP corporativo     : %PORTAL_IP%
echo   Porta exclusiva    : %PORTAL_PORT%
echo   Acesso na rede     : %PORTAL_URL%
echo.
echo ================================================================
echo.

rem ------------------------------------------------------------------
rem Validar index.html
rem ------------------------------------------------------------------

if not exist "%~dp0index.html" (
    echo ERRO: o arquivo index.html nao foi encontrado nesta pasta.
    echo.
    pause
    exit /b 1
)

rem ------------------------------------------------------------------
rem Detectar Python
rem ------------------------------------------------------------------

set "PY_CMD="

where py >nul 2>&1
if not errorlevel 1 set "PY_CMD=py"

if defined PY_CMD goto PYTHON_OK

where python >nul 2>&1
if not errorlevel 1 set "PY_CMD=python"

if not defined PY_CMD (
    echo ERRO: Python nao foi encontrado neste computador.
    echo.
    echo Instale ou habilite o comando py/python e tente novamente.
    echo.
    pause
    exit /b 1
)

:PYTHON_OK

%PY_CMD% --version >nul 2>&1
if errorlevel 1 (
    echo ERRO: nao foi possivel executar o Python.
    echo.
    pause
    exit /b 1
)

rem ------------------------------------------------------------------
rem Validar IP corporativo
rem ------------------------------------------------------------------

powershell.exe -NoProfile -Command ^
  "$ip = Get-NetIPAddress -AddressFamily IPv4 -IPAddress '%PORTAL_IP%' -ErrorAction SilentlyContinue; if ($ip) { exit 0 } else { exit 1 }"

if errorlevel 1 (
    echo ERRO: o IP %PORTAL_IP% nao esta ativo neste computador.
    echo.
    echo Confirme a conexao com a rede corporativa e execute:
    echo.
    echo   ipconfig
    echo.
    pause
    exit /b 1
)

rem ------------------------------------------------------------------
rem Determinar tipo de servidor
rem ------------------------------------------------------------------

if exist "%~dp0portal_server.py" (
    set "SERVER_MODE=PORTAL"
)

rem ------------------------------------------------------------------
rem Verificar e liberar somente a porta deste sistema
rem ------------------------------------------------------------------

echo Verificando a porta %PORTAL_PORT%...
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$listeners = @(Get-NetTCPConnection -LocalPort %PORTAL_PORT% -State Listen -ErrorAction SilentlyContinue);" ^
  "foreach ($listener in $listeners) {" ^
  "  $pidValue = [int]$listener.OwningProcess;" ^
  "  try {" ^
  "    $proc = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $pidValue) -ErrorAction Stop;" ^
  "    $cmd = [string]$proc.CommandLine;" ^
  "    if (($cmd -match 'http\.server') -or ($cmd -match 'portal_server\.py') -or ($cmd -match 'facchini_http_server')) {" ^
  "      Write-Host ('Encerrando servidor anterior desta porta. PID ' + $pidValue);" ^
  "      Stop-Process -Id $pidValue -Force -ErrorAction Stop;" ^
  "    } else {" ^
  "      Write-Host ('ERRO: a porta %PORTAL_PORT% esta ocupada por ' + $proc.Name + ' - PID ' + $pidValue);" ^
  "      exit 2;" ^
  "    }" ^
  "  } catch {" ^
  "    Write-Host ('ERRO ao verificar a porta %PORTAL_PORT%: ' + $_.Exception.Message);" ^
  "    exit 3;" ^
  "  }" ^
  "}"

if errorlevel 3 (
    echo.
    echo Nao foi possivel verificar ou liberar a porta %PORTAL_PORT%.
    echo.
    pause
    exit /b 1
)

if errorlevel 2 (
    echo.
    echo A porta %PORTAL_PORT% esta sendo utilizada por outro programa.
    echo O processo nao foi encerrado por seguranca.
    echo.
    pause
    exit /b 1
)

timeout /t 1 /nobreak >nul

powershell.exe -NoProfile -Command ^
  "$listener = Get-NetTCPConnection -LocalPort %PORTAL_PORT% -State Listen -ErrorAction SilentlyContinue; if ($listener) { exit 1 } else { exit 0 }"

if errorlevel 1 (
    echo ERRO: a porta %PORTAL_PORT% continua ocupada.
    echo.
    pause
    exit /b 1
)

rem ------------------------------------------------------------------
rem Iniciar sistema
rem ------------------------------------------------------------------

set "CACHE_TOKEN=%RANDOM%%RANDOM%%RANDOM%"

cls

echo.
echo ================================================================
echo   SISTEMA INICIADO
echo ================================================================
echo.
echo   Sistema            : %SYSTEM_NAME%
echo   Porta exclusiva    : %PORTAL_PORT%
echo.
echo   ACESSO LOCAL
echo   %LOCAL_URL%
echo.
echo   ACESSO NA REDE CORPORATIVA
echo   %PORTAL_URL%
echo.
echo ================================================================
echo.
echo   Cada sistema possui sua propria porta.
echo   Os demais sistemas podem permanecer executando simultaneamente.
echo.
echo   Para encerrar este sistema, pressione CTRL+C.
echo.
echo ================================================================
echo.

if /I "%SERVER_MODE%"=="PORTAL" goto START_PORTAL

:START_STATIC

start "" powershell.exe -NoProfile -WindowStyle Hidden -Command ^
  "Start-Sleep -Milliseconds 900; Start-Process '%PORTAL_URL%?v=%CACHE_TOKEN%'"

%PY_CMD% -m http.server %PORTAL_PORT% --bind 0.0.0.0

goto SERVER_ENDED

:START_PORTAL

if not exist "%~dp0assistente.config.json" (
    echo ERRO: portal_server.py foi encontrado, mas assistente.config.json nao existe.
    echo.
    pause
    exit /b 1
)

%PY_CMD% "%~dp0portal_server.py" ^
  --bind 0.0.0.0 ^
  --port %PORTAL_PORT% ^
  --display-ip %PORTAL_IP% ^
  --open-browser ^
  --cache-token %CACHE_TOKEN%

:SERVER_ENDED

echo.
echo ================================================================
echo   SERVIDOR ENCERRADO
echo ================================================================
echo.

pause
exit /b 0

rem ------------------------------------------------------------------
rem Pasta nao cadastrada
rem ------------------------------------------------------------------

:ERROR_FOLDER

cls

echo.
echo ================================================================
echo   ERRO - PASTA NAO CADASTRADA
echo ================================================================
echo.
echo   Pasta atual:
echo   %SYSTEM_NAME%
echo.
echo   Este BAT aceita somente estas pastas:
echo.
echo   facchini-portal-engenharia-processos
echo   facchini-guia-de-diagnostico
echo   facchini-solicitacao-de-retrabalho
echo   facchini-eficiencia
echo   facchini-processo-financiamento
echo   facchini-melhoria-continua
echo.
echo   Verifique se o nome da pasta esta exatamente correto.
echo.
echo ================================================================
echo.

pause
exit /b 1

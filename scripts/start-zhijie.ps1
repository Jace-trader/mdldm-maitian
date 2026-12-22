param([Parameter(Mandatory=$true)][string]$Library,[switch]$ServerOnly)
$ErrorActionPreference='Stop'
$root=(Get-Item -LiteralPath $Library).FullName
$project=Split-Path -Parent $PSScriptRoot
$session=Join-Path $root '.runtime\zhijie\session.json'
$port=8789
$env:ZHIJIE_PORT="$port"
$listener=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
if(!$listener){
    $server=Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList @('src/zhijie.mjs',('"{0}"' -f $root)) -WindowStyle Hidden -WorkingDirectory $project -PassThru
    $deadline=(Get-Date).AddSeconds(25)
    do {
        Start-Sleep -Milliseconds 250
        if($server.HasExited -or (Get-Date) -gt $deadline){throw 'Workspace startup failed'}
        $listener=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
    }until($listener -and (Test-Path -LiteralPath $session))
}
if(!(Test-Path -LiteralPath $session)){throw 'Port is in use'}
$owner=Get-Content -LiteralPath $session -Raw -Encoding UTF8|ConvertFrom-Json
if(@($listener).Count -ne 1 -or $listener.LocalAddress -ne '127.0.0.1' -or $listener.OwningProcess -ne $owner.pid -or $owner.address -ne "http://127.0.0.1:$port/zhijie/"){throw 'Unexpected local service'}
$process=Get-CimInstance Win32_Process -Filter "ProcessId=$($owner.pid)"
if($process.Name -ne 'node.exe' -or !$process.CommandLine.Contains('src/zhijie.mjs') -or !$process.CommandLine.Contains($root)){throw 'Unexpected workspace process'}
if($ServerOnly){Write-Output "Workspace ready on $port";return}
$module=([uri](Join-Path $PSScriptRoot 'open-zhijie.mjs')).AbsoluteUri
$file=([uri]$session).AbsoluteUri
$task='Zhijie '+(Get-Date -Format 'yyyyMMdd-HHmmss-fff')
ego-browser nodejs -e "const t=await createTaskSpace('$task');const m=await import('$module');await m.openDesk(t.page('p1'),new URL('$file'))"
if($LASTEXITCODE -ne 0){throw 'Ego Lite failed to open the workspace'}
ego-browser nodejs -e "const t=await useTaskSpace('$task');await t.finish({keep:['p1']})"
if($LASTEXITCODE -ne 0){throw 'Could not return the workspace tab'}

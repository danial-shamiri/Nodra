[CmdletBinding()]
param(
 [Parameter(Position=0)]
 [ValidateSet('menu','install','start','stop','restart','status','backup','logs','help')]
 [string]$Action='menu',
 [ValidatePattern('^[a-z0-9][a-z0-9_-]{0,47}$')][string]$Project='nodra-server',
 [ValidateRange(1,65535)][int]$WebPort=8788,
 [ValidateRange(1,65535)][int]$SshPort=2222,
 [string]$SshPublicKey,
 [string]$SourcePath,
 [ValidateSet('all','db','plan-designer','snapshot-worker','backup')][string]$Service='all',
 [ValidateRange(1,10000)][int]$Tail=80,
 [switch]$Follow,
 [ValidateRange(15,1800)][int]$Timeout=180
)
$ErrorActionPreference='Stop'
if(!$SourcePath){$SourcePath=Split-Path -Parent $PSScriptRoot}
$Project=$Project.ToLowerInvariant()
$prefix=if($Project -eq 'nodra-server'){'nodra_plan_designer'}else{"nodra_$Project"}
$workspace=$prefix+'_workspace'
$keys=$prefix+'_keys'
$database=$prefix+'_postgres_data'
$backups=$prefix+'_database_backups'
$image="nodra-plan-designer:$Project"
$folder='/workspace/Nodra/Nodra_Plan_Designer'
$services=@('db','plan-designer','snapshot-worker','backup')
function DockerCall {
 & docker @args
 if($LASTEXITCODE -ne 0){throw "Docker failed: $($args[0]) (exit $LASTEXITCODE)"}
}
function Find-Services {
 $found=@{}
 foreach($row in (DockerCall ps -a --filter "label=com.docker.compose.project=$Project" --format '{{.ID}}')){
  $info=(DockerCall inspect $row | ConvertFrom-Json)[0]
  $name=$info.Config.Labels.'com.docker.compose.service'
  if($name -notin $services -or $info.Config.Labels.'com.docker.compose.oneoff' -eq 'True'){continue}
  if($found.ContainsKey($name)){throw "Multiple $name containers in $Project."}
  $found[$name]=$info
 }
 return $found
}
function Wait-Ready($id){
 $deadline=(Get-Date).AddSeconds($Timeout)
 do{
  $state=(DockerCall inspect --format '{{json .State}}' $id | ConvertFrom-Json)
  if($state.Running -and (!$state.Health -or $state.Health.Status -eq 'healthy')){return}
  if($state.Status -eq 'exited'){throw "Container $id stopped. Check logs."}
  Start-Sleep -Seconds 2
 }while((Get-Date) -lt $deadline)
 throw "Timeout waiting for $id. Check logs."
}
function Show-Status {
 DockerCall ps -a --filter "label=com.docker.compose.project=$Project" --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
 $app=(Find-Services)['plan-designer']
 if($app.State.Running){
  $port=$app.NetworkSettings.Ports.'8786/tcp'[0].HostPort
  Write-Host "Website: http://127.0.0.1:$port/"
 }
}
function Install-Stack {
 if($WebPort -eq $SshPort){throw 'Choose different web and SSH ports.'}
 if((Find-Services).Count){throw 'This project already exists. Use start or a different -Project.'}
 $source=(Resolve-Path -LiteralPath $SourcePath).Path
 foreach($file in 'Dockerfile','compose.yaml','05-container-management/provision.sh','05-container-management/provision-db.sh','server/schema.sql','package-lock.json','04-maps/Plans/backup.json'){
  if(!(Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)){throw "Missing $file. Use a complete Plan Designer checkout with -SourcePath."}
 }
 if($SshPublicKey){
  $public=(Resolve-Path -LiteralPath $SshPublicKey).Path
  if((Get-Content -LiteralPath $public -TotalCount 1) -notmatch '^(ssh-ed25519|ssh-rsa|ecdsa-sha2-\S+) '){throw 'Expected an OpenSSH public key (.pub).'}
 }
 $existing=@(DockerCall volume ls -q)
 foreach($volume in $workspace,$keys,$database,$backups){
  if($volume -in $existing){throw "Existing volume $volume; refusing to initialize over data. Use start."}
 }
 DockerCall build -t $image $source
 DockerCall pull postgres:16-alpine
 DockerCall volume create --label "nodra.project=$Project" --label "nodra.web=$WebPort" --label "nodra.ssh=$SshPort" $workspace
 DockerCall volume create $keys
 DockerCall volume create $backups
 $helper=DockerCall create -v "${workspace}:/workspace" -v "${keys}:/keys" -v "${backups}:/backups" $image sh -c 'tr -d \\015 < /src/05-container-management/provision.sh | sh -e'
 try{
  if($SshPublicKey){DockerCall cp $public "${helper}:/input.pub"}
  DockerCall start -a $helper
  if((DockerCall inspect --format '{{.State.ExitCode}}' $helper) -ne '0'){throw 'Provisioning failed.'}
 }finally{DockerCall rm $helper | Out-Null}
 Start-Stack
}
function Start-Stack {
 $found=Find-Services
 if($found.Count -eq 4){
  foreach($name in $services){
   if(!$found[$name].State.Running){DockerCall start $found[$name].Id}
   Wait-Ready $found[$name].Id
  }
  Show-Status
  return
 }
 $volumes=@(DockerCall volume ls -q)
 if($workspace -notin $volumes -or $keys -notin $volumes -or $backups -notin $volumes){throw 'Workspace not initialized. Run install first.'}
 $labels=DockerCall volume inspect --format '{{json .Labels}}' $workspace | ConvertFrom-Json
 if($labels.'nodra.project' -ne $Project){throw 'This legacy stack is incomplete. Recover it using DOCKER.md.'}
 $env:NODRA_PREFIX=$prefix
 $env:NODRA_IMAGE=$image
 $env:NODRA_WEB_PORT=$labels.'nodra.web'
 $env:NODRA_SSH_PORT=$labels.'nodra.ssh'
 $env:NODRA_DATABASE='nodra_plan_designer'
 $spec=DockerCall run --rm -v "${workspace}:/workspace:ro" $image sh -c 'test -f /workspace/.ready && cat /workspace/Nodra/Nodra_Plan_Designer/compose.yaml'
 $spec | docker compose -p $Project -f - up -d --wait --wait-timeout $Timeout db
 if($LASTEXITCODE){throw 'Database did not start.'}
 $db=(Find-Services)['db']
 DockerCall run --rm -v "${workspace}:/workspace:ro" $image cat "$folder/05-container-management/provision-db.sh" | docker exec -i -u root $db.Id sh -c 'tr -d \\015 | sh -e'
 if($LASTEXITCODE){throw 'Database initialization failed.'}
 $spec | docker compose -p $Project -f - up -d --wait --wait-timeout $Timeout
 if($LASTEXITCODE){throw 'Startup failed. Check status and logs.'}
 Show-Status
}
function Stop-Stack {
 $found=Find-Services
 foreach($name in 'backup','snapshot-worker','plan-designer','db'){
  if($found[$name].State.Running){DockerCall stop -t 25 $found[$name].Id}
 }
}
function Invoke-Action($choice){
 switch($choice){
  'install' {Install-Stack}
  'status' {Show-Status}
  'start' {Start-Stack}
  'stop' {Stop-Stack}
  'restart' {Stop-Stack; Start-Stack}
  'backup' {
   $found=Find-Services
   if(!$found['backup'].State.Running -or !$found['db'].State.Running){throw 'Start the database and backup containers first.'}
   DockerCall exec $found['backup'].Id sh "$folder/server/backup.sh" --once
  }
  'logs' {
   $options=@('-p',$Project,'logs','--tail',"$Tail")
   if($Follow){$options+='--follow'}
   if($Service -ne 'all'){$options+=$Service}
   DockerCall compose @options
  }
 }
}
if($Action -eq 'help'){
 Write-Output 'Nodra [menu|install|start|stop|restart|status|backup|logs|help] [-Project name] [-Timeout seconds]'
 Write-Output 'install: [-SourcePath directory] [-WebPort 8788] [-SshPort 2222] [-SshPublicKey file.pub]'
 Write-Output 'logs: [-Service all|db|plan-designer|snapshot-worker|backup] [-Tail 80] [-Follow]'
 return
}
try{
 if(!(Get-Command docker -ErrorAction SilentlyContinue)){throw 'Install Docker with Compose and Linux containers.'}
 DockerCall info --format '{{.OSType}}' | Out-Null
 if($Action -ne 'menu'){Invoke-Action $Action; return}
 $choices=@('exit','start','stop','restart','status','backup','logs','exit','install')
 while($true){
  Write-Host "`nNodra Plan Designer | $Project"
  Write-Host '1. Start all     2. Stop all    3. Restart all'
  Write-Host '4. Status        5. Backup      6. Logs'
  Write-Host '7. Exit          8. Install on a new host'
  $pick=Read-Host 'Select 1-8'
  if($pick -notmatch '^[1-8]$'){continue}
  if($pick -eq '7'){break}
  try{Invoke-Action $choices[[int]$pick]}catch{Write-Host $_.Exception.Message -ForegroundColor Red}
 }
}catch{
 [Console]::Error.WriteLine($_.Exception.Message)
 exit 1
}

import { win32 } from 'node:path';

export const nativeTaskName = 'NaukriProfileManager-Hourly';
export const nativeTaskTag = 'NaukriProfileManager.Native.Hourly.v1';
function windowsPath(value) {
  if (typeof value !== 'string' || !/^[A-Za-z]:[\\/]/.test(value) || /["\r\n\0]/.test(value) || value.slice(2).includes(':')) throw new Error('A trusted local Windows path is required');
  return win32.normalize(value);
}


export function createNativeTaskSpec({ root, node, systemRoot, now = new Date(), background = false, disabled = false }) {
  root = windowsPath(root); node = windowsPath(node); systemRoot = windowsPath(systemRoot);
  const first = new Date(now); if (!Number.isFinite(first.getTime())) throw new Error('Invalid clock');
  first.setHours(first.getHours() + 1, 0, 0, 0);
  // Only path data is encoded. The fixed command decodes JSON as data; it
  // never evaluates the decoded text as PowerShell source.
  const paths = Buffer.from(JSON.stringify({ node, runner: win32.join(root, 'script/run-local.mjs') }), 'utf8').toString('base64');
  const command = "$ErrorActionPreference = 'Stop'; $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + paths + "')) | ConvertFrom-Json; & $p.node $p.runner --rotating-both; exit $LASTEXITCODE";
  return {
    name: nativeTaskName, tag: nativeTaskTag, workingDirectory: root,
    execute: win32.join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    arguments: '-NoProfile -NonInteractive -WindowStyle Hidden -Command "' + command + '"',
    firstRun: first.toISOString(), interval: 'PT1H', executionLimit: 'PT5M', multipleInstances: 'IgnoreNew',
    logon: background ? 'Password' : 'Interactive', disabled: !!disabled
  };
}

// Used by the installer and the in-memory scheduler-definition test. It only
// creates an ITaskDefinition. Registration and credential prompting remain in
// nativeTaskProgram below.
export const nativeTaskDefinitionProgram = String.raw`
  $definition=$service.NewTask(0)
  $definition.RegistrationInfo.Description=$spec.tag
  $definition.RegistrationInfo.Author='Local Naukri Profile Manager'
  $definition.Principal.UserId=$sid
  $definition.Principal.RunLevel=0
  $definition.Principal.LogonType=$(if($spec.logon -eq 'Password'){1}else{3})
  $definition.Settings.Enabled=(-not $spec.disabled)
  $definition.Settings.Hidden=$true
  $definition.Settings.MultipleInstances=2
  $definition.Settings.ExecutionTimeLimit=$spec.executionLimit
  $definition.Settings.StartWhenAvailable=$true
  $definition.Settings.DisallowStartIfOnBatteries=$false
  $definition.Settings.StopIfGoingOnBatteries=$false
  $definition.Settings.WakeToRun=$false
  $definition.Settings.RestartCount=0
  $trigger=$definition.Triggers.Create(1)
  $trigger.StartBoundary=[DateTimeOffset]::Parse($spec.firstRun).LocalDateTime.ToString('s')
  $trigger.Enabled=$true
  $trigger.Repetition.Interval=$spec.interval
  $trigger.Repetition.StopAtDurationEnd=$false
  $action=$definition.Actions.Create(0)
  $action.Path=$spec.execute
  $action.Arguments=$spec.arguments
  $action.WorkingDirectory=$spec.workingDirectory
`;

// A fixed native Task Scheduler API program. Configuration contains paths and
// scheduling options only; neither password ever crosses this JSON interface.
export const nativeTaskProgram = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $spec = $env:NAUKRI_NATIVE_TASK_SPEC | ConvertFrom-Json
  $operation = $env:NAUKRI_NATIVE_TASK_OPERATION
  function Emit($value) {
    $json=$value | ConvertTo-Json -Compress
    if($operation -eq 'install'){[IO.File]::WriteAllText((Join-Path $spec.workingDirectory '.naukri-native-install-result.json'),$json)}
    Write-Output $json
  }
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $sid = $identity.User.Value
  $storagePolicy=Get-ItemProperty -LiteralPath 'HKLM:/SYSTEM/CurrentControlSet/Control/Lsa' -Name DisableDomainCreds -ErrorAction SilentlyContinue
  $backgroundAvailable=$storagePolicy.DisableDomainCreds -ne 1
  $service = New-Object -ComObject 'Schedule.Service'
  $service.Connect()
  $folder = $service.GetFolder([string][char]92)
  $existing = $null
  try { $existing = $folder.GetTask($spec.name) }
  catch { $reason=$_.Exception; while($reason.InnerException){$reason=$reason.InnerException}; if ($reason.HResult -notin @(-2147024894,-2147024893)) { throw } }
  function Owned($task) {
    if ($task.Definition.RegistrationInfo.Description -ne $spec.tag) { return $false }
    $owner = $task.Definition.Principal.UserId
    if ($owner -notmatch '^S-1-') { $owner = [Security.Principal.NTAccount]::new($owner).Translate([Security.Principal.SecurityIdentifier]).Value }
    return $owner -eq $sid
  }
  function Matches($task) {
    $definition=$task.Definition
    if($definition.Actions.Count -ne 1 -or $definition.Triggers.Count -ne 1){return $false}
    $action=$definition.Actions.Item(1)
    $trigger=$definition.Triggers.Item(1)
    return $action.Type -eq 0 -and $action.Path -eq $spec.execute -and $action.Arguments -eq $spec.arguments -and $action.WorkingDirectory -eq $spec.workingDirectory -and $trigger.Type -eq 1 -and $trigger.Repetition.Interval -eq $spec.interval -and [string]::IsNullOrEmpty($trigger.Repetition.Duration) -and $definition.Principal.RunLevel -eq 0 -and $definition.Settings.MultipleInstances -eq 2 -and $definition.Settings.ExecutionTimeLimit -eq $spec.executionLimit
  }
  function Summary($task) {
    if ($null -eq $task) { return @{ exists=$false; name=$spec.name; backgroundAvailable=$backgroundAvailable } }
    $action=$task.Definition.Actions.Item(1)
    $next=$task.NextRunTime
    return @{
      exists=$true; name=$spec.name; enabled=$task.Enabled; state=[int]$task.State;
      runningInstances=$task.GetInstances(0).Count;
      backgroundAvailable=$backgroundAvailable;
      interval=$task.Definition.Triggers.Item(1).Repetition.Interval;
      logonType=[int]$task.Definition.Principal.LogonType;
      limited=([int]$task.Definition.Principal.RunLevel -eq 0);
      nextRunLocal= $(if($next.Year -gt 2000){$next.ToString('yyyy-MM-dd HH:mm:ss')}else{$null});
      lastResult=[int]$task.LastTaskResult;
      matchesCurrentCheckout=(Matches $task)
    }
  }
  if ($existing -and -not (Owned $existing)) { throw 'An unrelated task uses this name' }
  if ($operation -eq 'status') { Summary $existing | ConvertTo-Json -Compress; exit 0 }
  if ($operation -eq 'remove') {
    if ($existing) { $folder.DeleteTask($spec.name,0) }
    @{removed=$true;name=$spec.name} | ConvertTo-Json -Compress; exit 0
  }
  if ($operation -in @('enable','disable')) {
    if (-not $existing) { throw 'Task is not installed' }
    if($operation -eq 'enable' -and -not (Matches $existing)){throw 'Reinstall from this checkout before enabling a mismatched task'}
    $existing.Enabled=($operation -eq 'enable')
    Summary ($folder.GetTask($spec.name)) | ConvertTo-Json -Compress; exit 0
  }
  if ($operation -ne 'install') { throw 'Invalid task operation' }
  if($spec.logon -eq 'Password'){
    $policy=Get-ItemProperty -LiteralPath 'HKLM:/SYSTEM/CurrentControlSet/Control/Lsa' -Name DisableDomainCreds -ErrorAction SilentlyContinue
    if($policy.DisableDomainCreds -eq 1){Emit @{error='WINDOWS_CREDENTIAL_STORAGE_BLOCKED_BY_POLICY';code=1312};exit 2}
  }
${nativeTaskDefinitionProgram}
  if ($spec.logon -eq 'Password') {
    $credential=Get-Credential -UserName $identity.Name -Message 'Enter your Windows account password for the native hourly task to run after sign-out. This is NOT your Naukri password.'
    if ($null -eq $credential) { throw 'Local Windows credential entry cancelled' }
    $entered=[Security.Principal.NTAccount]::new($credential.UserName).Translate([Security.Principal.SecurityIdentifier]).Value
    if ($entered -ne $sid) { throw 'Use the same Windows account that owns the private local configuration' }
    try {
      $password=$credential.GetNetworkCredential().Password
      [void]$folder.RegisterTaskDefinition($spec.name,$definition,6,$credential.UserName,$password,1,$null)
    } finally { $password=$null; $credential.Password.Dispose(); $credential=$null }
  } else { [void]$folder.RegisterTaskDefinition($spec.name,$definition,6,$sid,$null,3,$null) }
  Emit (Summary ($folder.GetTask($spec.name)))
} catch {
  $reason=$_.Exception;while($reason.InnerException){$reason=$reason.InnerException}
  Emit @{error='NATIVE_TASK_OPERATION_FAILED';hresult=$reason.HResult}
  exit 1
}
`;

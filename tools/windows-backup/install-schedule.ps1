# Run once as the same Windows user who configured and verified the recipient.
# No admin credentials or ERP token are placed in Task Scheduler.
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$runner = Join-Path $PSScriptRoot 'recipient.mjs'
if (!(Test-Path (Join-Path $env:LOCALAPPDATA 'SumouMonthlyBackup\recipient.dpapi'))) { throw 'Configure recipient first.' }
$action = New-ScheduledTaskAction -Execute $node -Argument ('"' + $runner + '" run') -WorkingDirectory $PSScriptRoot
$daily = New-ScheduledTaskTrigger -Daily -At 3am
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$logon = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
if (Get-ScheduledTask -TaskName 'SumouMonthlyBackupRecipient' -ErrorAction SilentlyContinue) { throw 'Task already exists; review rather than replace it.' }
Register-ScheduledTask -TaskName 'SumouMonthlyBackupRecipient' -Action $action -Trigger @($daily,$logon) -Settings $settings -Principal $principal -Description 'Retrieve and locally verify encrypted monthly Sumou backups; server capture is independent.' | Out-Null
Get-ScheduledTask -TaskName 'SumouMonthlyBackupRecipient' | Select-Object TaskName,State

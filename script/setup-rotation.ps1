param([Parameter(Mandatory)][string]$NodeExecutable,[switch]$SelfTest,[switch]$Guided)
$ErrorActionPreference = 'Stop'
$project = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$configuration = Join-Path $project 'rotation.json'

function Protect-RotationFile([string]$Path) {
    $acl = New-Object Security.AccessControl.FileSecurity
    $acl.SetAccessRuleProtection($true, $false)
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($sid in @($owner, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow'))
    }
    $acl.SetOwner($owner)
    [IO.FileSystemAclExtensions]::SetAccessControl([IO.FileInfo]::new($Path), $acl)
}

function Write-RotationConfiguration([string]$Path, [bool]$Enabled, [string]$Folder, [string[]]$Headlines) {
    $folders = @($Folder -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
    if ($folders.Count -gt 20 -or $Headlines.Count -gt 100) { throw 'Too many values' }
    foreach ($entry in $folders) { if ($entry.Length -gt 4096 -or $entry.IndexOf([char]0) -ge 0) { throw 'Invalid folder' } }
    foreach ($text in $Headlines) { if ($text.Length -gt 250 -or $text.IndexOf([char]0) -ge 0) { throw 'Invalid headline' } }
    if ($Enabled -and -not $Folder -and -not $Headlines.Count) { $Enabled = $false }
    $temporary = $Path + '.setup-' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [IO.File]::WriteAllText($temporary, '')
        Protect-RotationFile $temporary
        $primary = if ($folders.Count) { $folders[0] } else { '' }
        $json = [ordered]@{ enabled = $Enabled; resumeFolder = $primary; resumeFolders = @($folders | Select-Object -Skip 1); headlines = @($Headlines) } | ConvertTo-Json -Depth 3
        [IO.File]::WriteAllText($temporary, $json, [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($Path)) {
            Protect-RotationFile $Path
        }
        [IO.File]::Move($temporary, $Path, $true)
        Protect-RotationFile $Path
    } finally { if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) } }
}

function Save-Rotation([string]$Path, [bool]$Enabled, [string]$Folder, [string[]]$Headlines) {
    $pending=$Path+'.pending-'+[guid]::NewGuid().ToString('N')+'.tmp'
    try {
        Write-RotationConfiguration $pending $Enabled $Folder $Headlines
        $start=[Diagnostics.ProcessStartInfo]::new()
        $start.FileName=$NodeExecutable
        $start.ArgumentList.Add((Join-Path $PSScriptRoot 'check-rotation.mjs'))
        $start.ArgumentList.Add('--file')
        $start.ArgumentList.Add($pending)
        $start.WorkingDirectory=$project
        $start.UseShellExecute=$false
        $start.CreateNoWindow=$true
        $start.RedirectStandardOutput=$true
        $start.RedirectStandardError=$true
        $start.Environment.Clear()
        foreach($key in @('PATH','SystemRoot','WINDIR','TEMP','TMP','USERPROFILE')){$value=[Environment]::GetEnvironmentVariable($key);if($null -ne $value){$start.Environment[$key]=$value}}
        $process=[Diagnostics.Process]::new();$process.StartInfo=$start
        try {
            [void]$process.Start()
            if(-not $process.WaitForExit(15000)){$process.Kill();throw 'Validation timeout'}
            [void]$process.StandardOutput.ReadToEnd();[void]$process.StandardError.ReadToEnd()
            if($process.ExitCode -ne 0){throw 'Pending rotation rejected; previous file retained'}
        }finally{$process.Dispose()}
        [IO.File]::Move($pending,$Path,$true)
    }finally{if([IO.File]::Exists($pending)){[IO.File]::Delete($pending)}}
}

if ($SelfTest) {
    $temporary = Join-Path ([IO.Path]::GetTempPath()) ('naukri-rotation-test-' + [guid]::NewGuid().ToString('N') + '.json')
    try {
        Write-RotationConfiguration $temporary $true '' @('Synthetic headline one', 'Synthetic "headline" two')
        Save-Rotation $temporary $true '' @('Synthetic replacement')
        $saved = [IO.File]::ReadAllText($temporary) | ConvertFrom-Json
        $acl = Get-Acl -LiteralPath $temporary
        if (-not $saved.enabled -or $saved.headlines[0] -ne 'Synthetic replacement' -or -not $acl.AreAccessRulesProtected -or @($acl.Access).Count -ne 2) { throw 'Self-test failed' }
        $before=[IO.File]::ReadAllText($temporary);$rejected=$false
        try{Save-Rotation $temporary $true '\\synthetic.invalid\share' @('Synthetic headline')}catch{$rejected=$true}
        if(-not $rejected -or [IO.File]::ReadAllText($temporary) -cne $before){throw 'Invalid rotation replaced existing settings'}
        $first = Join-Path ([IO.Path]::GetTempPath()) ('naukri-folders-' + [guid]::NewGuid().ToString('N'))
        $second = $first + '-extra'
        try {
            [void][IO.Directory]::CreateDirectory($first); [void][IO.Directory]::CreateDirectory($second)
            [IO.File]::WriteAllText((Join-Path $first 'A.pdf'), 'synthetic discovery fixture')
            [IO.File]::WriteAllText((Join-Path $second 'A.pdf'), 'different synthetic discovery fixture')
            Save-Rotation $temporary $true ($first + "`r`n" + $second) @('Synthetic multi-folder headline')
            $saved = [IO.File]::ReadAllText($temporary) | ConvertFrom-Json
            if ($saved.resumeFolder -ne $first -or @($saved.resumeFolders).Count -ne 1 -or $saved.resumeFolders[0] -ne $second) { throw 'Multiple folders were not saved' }
        } finally {
            foreach ($directory in @($first,$second)) {
                $file = Join-Path $directory 'A.pdf'
                if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) }
                if ([IO.Directory]::Exists($directory)) { [IO.Directory]::Delete($directory) }
            }
        }
        Write-Output 'Private rotation setup checks passed: multiple folders, pending validation, unchanged file on rejection, and private user/SYSTEM permissions.'
    } finally { if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) } }
    exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$script:guidedSaved = $false
$form = New-Object Windows.Forms.Form
$form.Text = 'Private Naukri rotation setup'
$form.ClientSize = [Drawing.Size]::new(720, 620)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.TopMost = $true
$form.Font = [Drawing.Font]::new('Segoe UI', 10)

$intro = New-Object Windows.Forms.Label
$intro.Location = [Drawing.Point]::new(20, 15)
$intro.Size = [Drawing.Size]::new(680, 55)
$intro.Text = "Choose local resume folders and enter headlines below. Password settings are untouched.`nSave configures rotation only. It does not contact Naukri or install a schedule."
$form.Controls.Add($intro)
$enabled = New-Object Windows.Forms.CheckBox
$enabled.Text = 'Enable independent rotation after successful runs'
$enabled.Location = [Drawing.Point]::new(20, 75)
$enabled.Size = [Drawing.Size]::new(660, 28)
$enabled.Checked = $true
$form.Controls.Add($enabled)
$folderLabel = New-Object Windows.Forms.Label
$folderLabel.Text = 'Resume folders (one per line; PDF/DOCX files directly inside each folder)'
$folderLabel.Location = [Drawing.Point]::new(20, 115)
$folderLabel.Size = [Drawing.Size]::new(680, 24)
$form.Controls.Add($folderLabel)
$folder = New-Object Windows.Forms.TextBox
$folder.Location = [Drawing.Point]::new(20, 145)
$folder.Size = [Drawing.Size]::new(550, 65)
$folder.Multiline = $true
$folder.AcceptsReturn = $true
$folder.ScrollBars = 'Vertical'
$folder.MaxLength = 83000
$form.Controls.Add($folder)
$browse = New-Object Windows.Forms.Button
$browse.Text = 'Add folder'
$browse.Location = [Drawing.Point]::new(580, 142)
$browse.Size = [Drawing.Size]::new(120, 32)
$browse.Add_Click({
    $dialog = New-Object Windows.Forms.FolderBrowserDialog
    $dialog.Description = 'Select the trusted local folder containing only resumes you want uploaded.'
    $dialog.ShowNewFolderButton = $false
    if ($dialog.ShowDialog($form) -eq 'OK') { $folder.Lines = [string[]]@(@($folder.Lines) + $dialog.SelectedPath | Where-Object { $_.Trim() } | Select-Object -Unique) }
    $dialog.Dispose()
})
$form.Controls.Add($browse)
$headlineLabel = New-Object Windows.Forms.Label
$headlineLabel.Text = 'Headlines (optional; one per line, maximum 250 characters each)'
$headlineLabel.Location = [Drawing.Point]::new(20, 235)
$headlineLabel.Size = [Drawing.Size]::new(680, 25)
$form.Controls.Add($headlineLabel)
$headlines = New-Object Windows.Forms.TextBox
$headlines.Multiline = $true
$headlines.AcceptsReturn = $true
$headlines.ScrollBars = 'Vertical'
$headlines.Location = [Drawing.Point]::new(20, 265)
$headlines.Size = [Drawing.Size]::new(680, 180)
$headlines.MaxLength = 30000
$form.Controls.Add($headlines)
$notes = New-Object Windows.Forms.Label
$notes.Location = [Drawing.Point]::new(20, 460)
$notes.Size = [Drawing.Size]::new(680, 65)
$notes.Text = "Folders rotate in the listed order, files alphabetically inside each; headlines independently.`nLeave a source blank to use its existing single .env value. Failed runs do not advance rotation.`nUse the same trusted local drive as Node.js. Network shares and links are unsupported."
$form.Controls.Add($notes)
$feedback = New-Object Windows.Forms.Label
$feedback.Location = [Drawing.Point]::new(20, 525)
$feedback.Size = [Drawing.Size]::new(680, 38)
$feedback.Text = 'Folder/headlines stay in a private local rotation.json file. No values are copied to chat.'
$form.Controls.Add($feedback)
$save = New-Object Windows.Forms.Button
$save.Text = 'Save rotation settings'
$save.Location = [Drawing.Point]::new(340, 575)
$save.Size = [Drawing.Size]::new(215, 33)
$save.Add_Click({
    try {
        $values = @($headlines.Lines | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        Save-Rotation $configuration $enabled.Checked $folder.Text.Trim() $values
        $feedback.Text = 'Saved privately and validated. Use npm run update when ready. No update was sent.'
        $script:guidedSaved = $true
        if($Guided){$form.Close()}
    } catch { $feedback.Text = 'Settings are not ready. Check the local folder, permissions and headline limits. No update was sent.' }
})
$form.Controls.Add($save)
$close = New-Object Windows.Forms.Button
$close.Text = 'Close'
$close.Location = [Drawing.Point]::new(570, 575)
$close.Size = [Drawing.Size]::new(130, 33)
$close.Add_Click({ $form.Close() })
$form.Controls.Add($close)
try {
    if ([IO.File]::Exists($configuration)) {
        if ([IO.FileInfo]::new($configuration).Length -gt 256KB) { throw 'Invalid settings' }
        $old = [IO.File]::ReadAllText($configuration) | ConvertFrom-Json
        $enabled.Checked = $old.enabled -eq $true
        $folder.Lines = [string[]]@(@($old.resumeFolder) + @($old.resumeFolders) | Where-Object { $_ } | Select-Object -Unique)
        $headlines.Lines = [string[]]@($old.headlines)
    }
} catch { $feedback.Text = 'Existing rotation settings could not be loaded. Saving will replace them with the fields shown.' }
$form.Add_Shown({ $form.Activate(); $form.BringToFront() })
[void]$form.ShowDialog()
$form.Dispose()
if($Guided -and -not $script:guidedSaved){exit 3}

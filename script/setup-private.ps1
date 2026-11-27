param(
    [Parameter(Mandatory)][string]$ProjectDirectory,
    [Parameter(Mandatory)][string]$NodeExecutable,
    [Parameter(Mandatory)][string]$StatusPath,
    [switch]$SelfTest,
    [switch]$SetupOnly
)
$ErrorActionPreference = 'Stop'

function Set-PrivateFileAcl([string]$Path) {
    $security = [System.Security.AccessControl.FileSecurity]::new()
    $security.SetAccessRuleProtection($true, $false)
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $system = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    foreach ($sid in @($identity, $system)) {
        $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow')
        $security.AddAccessRule($rule)
    }
    $security.SetOwner($identity)
    [System.IO.FileSystemAclExtensions]::SetAccessControl([System.IO.FileInfo]::new($Path), $security)
}

function Write-PrivateConfiguration([string]$Path, [System.Collections.IDictionary]$Values) {
    $temporary = "$Path.setup-$([guid]::NewGuid().ToString('N')).tmp"
    try {
        # Protect the empty file before any personal value is written.
        [System.IO.File]::WriteAllText($temporary, '')
        Set-PrivateFileAcl $temporary
        $lines = foreach ($key in $Values.Keys) {
            $value = [string]$Values[$key]
            if ($value.Contains("`r") -or $value.Contains("`n")) { throw 'Unsupported multiline input' }
            # The app's parser removes one outer quote pair; it is not a shell.
            $key + '="' + $value + '"'
        }
        [System.IO.File]::WriteAllText($temporary, (($lines -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))
        [System.IO.File]::Move($temporary, $Path, $true)
    } finally {
        if ([System.IO.File]::Exists($temporary)) { [System.IO.File]::Delete($temporary) }
    }
}

function Set-SetupStatus([string]$State) {
    # Deliberately no email, password, profile ID, paths, response or exception.
    $status = @{ state = $State; time = [DateTimeOffset]::UtcNow.ToString('o') } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($StatusPath, $status)
}

function Invoke-LocalUpdater([bool]$CheckOnly, [string]$PendingPath = '') {
    $start = [System.Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $NodeExecutable
    $start.WorkingDirectory = $ProjectDirectory
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    if ($PendingPath) {
        $start.ArgumentList.Add([System.IO.Path]::Combine($ProjectDirectory, 'script', 'validate-private-setup.mjs'))
        $start.ArgumentList.Add($PendingPath)
    } else {
        $start.ArgumentList.Add([System.IO.Path]::Combine($ProjectDirectory, 'script', 'run-local.mjs'))
        if ($CheckOnly) { $start.ArgumentList.Add('--check') }
    }
    $start.Environment.Clear()
    foreach ($key in @('PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LANG', 'TZ')) {
        $value = [Environment]::GetEnvironmentVariable($key)
        if ($null -ne $value) { $start.Environment[$key] = $value }
    }
    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $start
    try {
        [void]$process.Start()
        if (-not $process.WaitForExit(110000)) {
            $process.Kill($true)
            return -1
        }
        # Consume internally; never forward arbitrary child output into chat.
        [void]$process.StandardOutput.ReadToEnd()
        [void]$process.StandardError.ReadToEnd()
        return $process.ExitCode
    } finally { $process.Dispose() }
}

function Commit-PrivateConfiguration([string]$Path, [System.Collections.IDictionary]$Values) {
    $pending = $Path + '.pending-' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        Write-PrivateConfiguration $pending $Values
        if ((Invoke-LocalUpdater $true $pending) -ne 0) { throw 'Pending configuration rejected; previous file retained' }
        [IO.File]::Move($pending, $Path, $true)
    } finally { if ([IO.File]::Exists($pending)) { [IO.File]::Delete($pending) } }
}

if ($SelfTest) {
    $testDirectory = [System.IO.Path]::Combine($ProjectDirectory, '.private-setup-test-' + [guid]::NewGuid().ToString('N'))
    [void][System.IO.Directory]::CreateDirectory($testDirectory)
    $testFile = [System.IO.Path]::Combine($testDirectory, '.env')
    try {
        $fakePassword = ' fake=$value;"quoted" ' + "'" + ' '
        Write-PrivateConfiguration $testFile ([ordered]@{ INPUT_PASSWORD = $fakePassword })
        $content = [System.IO.File]::ReadAllText($testFile)
        $encoded = $content.Trim().Split('=', 2)[1].Trim()
        $decoded = $encoded.Substring(1, $encoded.Length - 2)
        if ($decoded -cne $fakePassword) { throw 'Password serialization test failed' }
        $acl = Get-Acl -LiteralPath $testFile
        if (-not $acl.AreAccessRulesProtected -or @($acl.Access).Count -ne 2) { throw 'Private ACL test failed' }
        try {
            Write-PrivateConfiguration $testFile ([ordered]@{ INPUT_PASSWORD = "fake`nINJECTED=value" })
            throw 'Newline rejection test failed'
        } catch { if ($_.Exception.Message -eq 'Newline rejection test failed') { throw } }
        $before = [IO.File]::ReadAllText($testFile)
        $rejected = $false
        try { Commit-PrivateConfiguration $testFile ([ordered]@{INPUT_PASSWORD='fake-invalid-candidate'}) }
        catch { $rejected = $true }
        if (-not $rejected -or [IO.File]::ReadAllText($testFile) -cne $before) { throw 'Pending validation replaced the original file' }
        Write-Output 'Private setup checks passed: password round-trip, newline rejection, private ACL and invalid-candidate preservation.'

    } finally {
        foreach ($file in [System.IO.Directory]::EnumerateFiles($testDirectory)) { [System.IO.File]::Delete($file) }
        [System.IO.Directory]::Delete($testDirectory)
    }
    exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$script:setupSaved = $false
Set-SetupStatus 'opening_private_window'

$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Private local Naukri setup — password stays on this computer'
$form.ClientSize = [System.Drawing.Size]::new(730, 570)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.TopMost = $true
$form.Font = [System.Drawing.Font]::new('Segoe UI', 10)

$intro = [System.Windows.Forms.Label]::new()
$intro.Location = [System.Drawing.Point]::new(20, 15)
$intro.Size = [System.Drawing.Size]::new(690, 55)
$intro.Text = "Enter details only in this local window. They are saved to a private .env file, not sent to chat.`nRun sends the selected account/profile data to Naukri. Discord remains disabled."
$form.Controls.Add($intro)

$script:inputs = @{}
function Add-Input([string]$Key, [string]$Caption, [int]$Y, [bool]$Secret = $false) {
    $label = [System.Windows.Forms.Label]::new()
    $label.Text = $Caption
    $label.Location = [System.Drawing.Point]::new(20, $Y + 3)
    $label.Size = [System.Drawing.Size]::new(190, 25)
    $field = [System.Windows.Forms.TextBox]::new()
    $field.Location = [System.Drawing.Point]::new(215, $Y)
    $field.Size = [System.Drawing.Size]::new(475, 28)
    $field.UseSystemPasswordChar = $Secret
    $form.Controls.AddRange(@($label, $field))
    $script:inputs[$Key] = $field
}

Add-Input 'INPUT_USERNAME' 'Naukri login email' 85
Add-Input 'INPUT_PASSWORD' 'Naukri password' 130 $true
Add-Input 'INPUT_PROFILE_ID' 'Naukri profile ID' 175
Add-Input 'INPUT_RESUME_HEADLINE' 'Headline (1–250 chars)' 265
Add-Input 'INPUT_RESUME_PATH' 'Local PDF or DOCX path' 310
$script:inputs['INPUT_RESUME_HEADLINE'].MaxLength = 250
$script:inputs['INPUT_RESUME_PATH'].Width = 375

$modeLabel = [System.Windows.Forms.Label]::new()
$modeLabel.Text = 'What to update'
$modeLabel.Location = [System.Drawing.Point]::new(20, 223)
$modeLabel.Size = [System.Drawing.Size]::new(190, 25)
$mode = [System.Windows.Forms.ComboBox]::new()
$mode.Location = [System.Drawing.Point]::new(215, 220)
$mode.Width = 300
$mode.DropDownStyle = 'DropDownList'
[void]$mode.Items.AddRange(@('headline', 'resume', 'both'))
$mode.SelectedIndex = 0
if($SetupOnly){$mode.SelectedIndex=2}
$form.Controls.AddRange(@($modeLabel, $mode))

$browse = [System.Windows.Forms.Button]::new()
$browse.Text = 'Browse...'
$browse.Location = [System.Drawing.Point]::new(600, 308)
$browse.Size = [System.Drawing.Size]::new(90, 32)
$browse.Add_Click({
    $dialog = [System.Windows.Forms.OpenFileDialog]::new()
    $dialog.Filter = 'Resume files (*.pdf;*.docx)|*.pdf;*.docx|PDF files (*.pdf)|*.pdf|Word files (*.docx)|*.docx'
    $dialog.CheckFileExists = $true
    if ($dialog.ShowDialog($form) -eq 'OK') { $script:inputs['INPUT_RESUME_PATH'].Text = $dialog.FileName }
    $dialog.Dispose()
})
$form.Controls.Add($browse)

$help = [System.Windows.Forms.Label]::new()
$help.Location = [System.Drawing.Point]::new(20, 355)
$help.Size = [System.Drawing.Size]::new(690, 55)
$help.Text = "Profile ID: use your own profileId from Naukri's profile/API details. It is not your email.`nFor PDF/DOCX, use the same trusted local drive as Node.js (normally C:). Network shares are blocked."
$form.Controls.Add($help)

$feedback = [System.Windows.Forms.Label]::new()
$feedback.Location = [System.Drawing.Point]::new(20, 420)
$feedback.Size = [System.Drawing.Size]::new(690, 65)
$feedback.Text = 'Your password is masked. No field values are copied to chat or placed in command arguments.'
$form.Controls.Add($feedback)

$save = [System.Windows.Forms.Button]::new()
$save.Text = 'Save only'
$save.Location = [System.Drawing.Point]::new(215, 505)
$save.Size = [System.Drawing.Size]::new(130, 38)
$run = [System.Windows.Forms.Button]::new()
$run.Text = 'Save and run once'
$run.Location = [System.Drawing.Point]::new(365, 505)
$run.Size = [System.Drawing.Size]::new(175, 38)
$close = [System.Windows.Forms.Button]::new()
$close.Text = 'Close'
$close.Location = [System.Drawing.Point]::new(560, 505)
$close.Size = [System.Drawing.Size]::new(130, 38)
$form.Controls.AddRange(@($save, $run, $close))
if($SetupOnly){$run.Visible=$false;$save.Text='Save credentials';$intro.Text="Private setup only. Save credentials locally, then this window closes.`nNo profile update can be started from this setup step."}
$close.Add_Click({ $form.Close() })

function Save-AndMaybeRun([bool]$RunNow) {
    if($SetupOnly){$RunNow=$false}
    $save.Enabled = $false
    $run.Enabled = $false
    $close.Enabled = $false
    $form.UseWaitCursor = $true
    try {
        $values = [ordered]@{}
        foreach ($key in $script:inputs.Keys) { $values[$key] = $script:inputs[$key].Text }
        $values['INPUT_MODE'] = [string]$mode.SelectedItem
        if (-not $values.INPUT_USERNAME.Trim() -or -not $values.INPUT_PASSWORD -or $values.INPUT_PROFILE_ID -notmatch '^[A-Za-z0-9_-]{1,200}$') {
            $feedback.Text = 'Enter your Naukri email, password and valid profile ID. No data has been sent.'
            return
        }
        $environmentFile = [System.IO.Path]::Combine($ProjectDirectory, '.env')
        if ([System.IO.File]::Exists($environmentFile)) {
            $replace = [System.Windows.Forms.MessageBox]::Show($form, 'Replace the existing local .env with the values in this window?', 'Replace local configuration?', 'YesNo', 'Question')
            if ($replace -ne 'Yes') { return }
        }
        Commit-PrivateConfiguration $environmentFile $values
        $script:inputs['INPUT_PASSWORD'].Clear()
        $values.Clear()
        Set-SetupStatus 'saved_private_configuration'
        if ((Invoke-LocalUpdater $true) -ne 0) {
            Set-SetupStatus 'configuration_validation_failed'
            $feedback.Text = 'Saved privately, but configuration validation failed. Check the fields locally. No update was sent.'
            return
        }
        if (-not $RunNow) {
            Set-SetupStatus 'saved_and_validated'
            $script:setupSaved = $true
            $feedback.Text = 'Saved and validated privately. No update was sent. You may close this window.'
            if($SetupOnly){$form.Close()}
            return
        }
        Set-SetupStatus 'running_update'
        $feedback.Text = 'Running one Naukri update. Please wait. No password or private response is displayed.'
        $form.Refresh()
        $exitCode = Invoke-LocalUpdater $false
        if ($exitCode -eq 0) {
            Set-SetupStatus 'update_http_200'
            $feedback.Text = 'Naukri requests returned HTTP 200. Check your Naukri profile to confirm the result. You may close this window.'
        } elseif ($exitCode -eq 2) {
            Set-SetupStatus 'rotation_state_needs_review'
            $feedback.Text = 'Naukri accepted the update, but rotation state could not be saved. Do not repeat the update automatically; ask Codex to check the local rotation state.'
        } else {
            Set-SetupStatus 'update_failed'
            $feedback.Text = 'The update did not complete. Your .env remains private. Inspect local status without sharing your password. A combined update may have partially applied.'
        }
    } catch {
        Set-SetupStatus 'setup_failed'
        $feedback.Text = 'Local setup could not complete. No private details are displayed. Existing valid settings were retained.'
    } finally {
        $form.UseWaitCursor = $false
        $save.Enabled = $true
        $run.Enabled = $true
        $close.Enabled = $true
    }
}
$save.Add_Click({ Save-AndMaybeRun $false })
$run.Add_Click({ Save-AndMaybeRun $true })
$form.Add_Shown({
    Set-SetupStatus 'private_window_visible'
    $form.Activate()
    $form.BringToFront()
})
[void]$form.ShowDialog()
$form.Dispose()
if($SetupOnly -and -not $script:setupSaved){exit 3}

# Set up this checkout

No assistant is required. Install a standard Node.js LTS 24+ first if needed, then double-click `setup.cmd` or run `npm run setup` from a trusted Node terminal. The guided wizard handles the steps below, including private forms and native scheduling. It may offer to install Microsoft PowerShell 7 with your local consent. No npm packages are needed.

Use `npm run doctor` for read-only diagnostics. Cancelled setup returns exit code 3; validation/installation failures return nonzero without enabling a new task. A task paused for editing stays disabled if you cancel, and existing private files are preserved when proposed edits fail validation. Rerun setup when ready.

The remaining sections document manual setup and recovery. Once installed, the hourly task needs **no AI and no Codex app**.

## 1. Prerequisites

- Use a trusted Windows device with Node.js 24+ and Git.
- For private GUI setup, install a standard PowerShell 7 from Microsoft if it is not already installed. The setup helper can also reuse an existing Codex-bundled PowerShell, but Codex is optional.
- Keep this checkout at a stable local path, for example `C:\Apps\NaukriUpdater`. The task records the current paths when installed.
- Clone this private profile-updater repository using your own GitHub sign-in. The permanent clone URL is `https://github.com/J4vedskh/naukri-profile-manager-local.git`. Never paste a GitHub token into chat.
- The separate applications runner is `https://github.com/J4vedskh/naukri-applications-windows.git`. It has separate local state and can run on the same PC.
- Do not install npm packages: this project has no external package dependencies.

## 2. Private rotation settings

Run `npm run rotation:setup`, or double-click `script/setup-rotation.cmd`.

Enter one or more dedicated local folders (one per line) containing the PDF/DOCX resumes you want uploaded. The Add folder button appends a folder. Enter one headline per line, in the desired order. Save the settings.

Resumes rotate in folder order, alphabetically within each folder; headlines rotate independently. Existing `resumeFolder` settings remain supported; `resumeFolders` adds up to 20 total folders. Each folder must contain a supported resume. Duplicate folder paths are read once, and identical filenames in different folders remain separate choices. Adding or reordering folders starts a new resume cycle; it does not reset the headline cursor. Subfolders, symlinks, hidden files, Word temporary files and unsupported extensions are ignored. Up to 200 resume candidates / 1,000 folder entries in total across all folders and 100 headlines of 250 characters each are supported. Blank and exact duplicate headlines are ignored. An invalid selected document stops before login; it is not silently replaced by another file.

## 3. Private Naukri settings

From this project folder, run `npm run credentials:setup`, or double-click `script/setup-private.cmd`.

Enter email, Naukri password and profile ID **only in that local window**. Select `both` for combined updates. With rotation configured first, the single-headline and single-file fields can be left blank. Saving alone does not update the profile. Use your own profile ID from Naukri; do not guess it. To find it without sharing session data:

1. Sign into Naukri in your usual browser and open your profile.
2. Open the browser's developer tools and its Network tab, then refresh.
3. Inspect Naukri's own Fetch/XHR profile/dashboard requests for the `profileId` field in their local response or request data.
4. Copy only that ID into the local setup window. Do not copy cookies, tokens, complete responses or “Copy as cURL” into chat or the repository.

Do not ask the assistant to read `.env`, echo environment variables, or collect passwords in chat. The assistant may run the safe check command; it prints no values.

## 4. Validate without an update

```text
npm run rotation:check
node script/run-local.mjs --check --rotating-both
npm run check-build
```

These checks do not contact Naukri. The first checks source counts; the actual upload additionally validates the selected file's contents. Shipped `dist` files are ready to run. Rebuild with `npm run package` only after a deliberate source change.

## 5. Native hourly scheduling

For both signed-in and signed-out execution:

```text
npm run task:install -- --background
npm run task:status
```

Enter your **Windows account password only in the local Windows prompt**. Windows Task Scheduler manages that credential. Never put it into `.env`, source, commands, the repository or chat. Use the same Windows account that owns the private local configuration. If Windows rejects the logon or denies the required task permission, stop and ask the user to resolve it locally; do not weaken policy or switch to another account without approval. The installer detects DisableDomainCreds=1 and returns WINDOWS_CREDENTIAL_STORAGE_BLOCKED_BY_POLICY before requesting a password. In that case signed-in mode is the supported local alternative; signed-out operation needs an IT-approved arrangement.

For signed-in-only execution, use `npm run task:install` instead. It does not need a Windows password and can run with the screen locked. The PC must be awake in either mode.

The guided installer checks for queued/running updates and guards again after pausing an existing task, and before enabling one. The installer detects this checkout and Node's executable. The task is `NaukriProfileManager-Hourly`, repeats hourly without an end date, ignores overlapping instances and runs at limited privilege. Its command starts the hardened local combined-rotation runner. Its first run is the next whole local hour. Windows may run one catch-up attempt when the PC becomes available after a missed trigger. Installation does not run it immediately.

If replacing another profile-update schedule, install with `--disabled` first. Verify task status and `matchesCurrentCheckout: true`, pause the old profile-update schedule, then run `npm run task:enable`. Never leave two schedulers or two devices updating this Naukri profile's resume or headline. The separate applications runner can coexist because it applies to jobs rather than profile content.

If you move the checkout or Node installation, rerun the native installer to update the paths. Another device needs its own local settings, resumes, Windows registration and private credentials. Cursor state is local, not synchronized through GitHub.

## 6. Safe failure handling

If Windows requires a web proxy and direct Naukri TCP connections time out, a private local `.naukri-network.json` containing `{"useWindowsSystemProxy":true}` enables the existing Windows-configured route. This option requires Windows and Node.js 24.5+. It changes no Windows settings. The file is excluded from Git. With no file, connections stay direct.

This mode uses a dedicated native HTTPS agent for each allowed Naukri request. Only the proxy chosen by Windows for that exact Naukri hostname is used. Proxy environment variables, embedded proxy passwords, proxy authentication and extra certificate authorities are unsupported. TLS stays validated against public roots and the Naukri hostname. A proxy sees connection metadata; it does not receive plaintext Naukri passwords or resumes through the validated TLS tunnel. If proxy policy blocks the connection or its certificate cannot be validated, stop and ask your network administrator; do not bypass it.

During the existing two-minute readiness window, temporary Windows proxy-lookup failures can be retried without sending credentials. A failed connection discards its cached route so Windows can resolve an updated route after wake or reconnect. Invalid settings, proxy rejection and certificate failures still stop immediately. Login, headline and resume POST requests are never replayed.

After wake or reconnect, login first waits up to two minutes for a certificate-validated TLS connection to Naukri. Only credential-free handshakes may repeat during this wait. A certificate failure stops immediately. The login POST then has a 45-second deadline; profile requests keep their 20-second deadlines. No login, headline or resume POST is retried. `NETWORK_NOT_READY` means connection readiness failed before the login body was sent. Pending-review and duplicate-run guards remain in effect.

Successful hourly runs record their completion hour and time. A slow run that crosses an hour boundary still blocks another run in its completion hour, and the five-minute cross-hour grace period starts at completion. Older success records remain supported.

For a deliberate extra combined update from one already configured folder, run `npm run update -- --resume-folder "C:\Your\Configured Resume Folder"`. This manual option uploads the next resume from that folder and the next headline. It preserves the full configured folder list and resumes the normal combined cursor after success. It may run again within the same hour because it is an explicit manual request; hourly runs still deduplicate normally. Pending-review and overlap guards still apply. Use `--check --resume-folder "C:\Your\Configured Resume Folder"` with `node script/run-local.mjs` for validation without an upload.

- Do not automatically retry a failed or interrupted update. Check the fixed error category/status without exposing private values.
- `.naukri-hourly-pending` blocks further automatic attempts after uncertainty. `.naukri-rotation/update.lock` can remain after a killed process. Do not remove either until the user has checked the real Naukri result and confirmed no updater is running.
- Exit code 2 means accepted requests may already have changed the profile while local state needs review. Do not resend blindly.
- Use `npm run task:disable` while investigating. Do not loosen `.env` permissions, disable TLS checks, use a proxy, export cookies or add an AI schedule as a workaround.
- To reset rotation deliberately, remove `state.json` only while the task is disabled and no updater is running. Keep `.env` and personal documents intact.

## Verification commands for code changes

`npm test` runs synthetic offline tests and needs a trusted OpenSSL executable (Git for Windows provides one). `OPENSSL_BIN` can point to an existing trusted install. `npm run check-build` verifies every generated module. Optional scheduler tests use `python -m unittest scheduler.test_scheduler_config scheduler.test_security` with Python 3.12+.

The build uses Node's TypeScript annotation stripper and JavaScript syntax checks; it does not perform a separate TypeScript type-check. Naukri compatibility must be maintained against official sources if the service changes.

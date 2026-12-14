# Local Naukri resume and headline updater

Updates your own Naukri profile using local Node.js code. **No AI is used by the updater or the native Windows hourly task.** There are no third-party runtime packages to install.

- Upload PDF or DOCX resumes with their original safe filenames.
- Rotate resumes from multiple local folders, in folder order and alphabetically within each.
- Rotate multiple headlines independently, in the order you enter them.
- Advance rotation only after a successful run; protect overlapping and uncertain runs.
- Keep passwords, resumes, headlines and state on the device. Profile requests go only to the explicitly allowed Naukri HTTPS endpoints.

## Install without an AI assistant

1. Clone the permanent private profile-updater repository using your own GitHub access:

   ```powershell
   git clone https://github.com/J4vedskh/naukri-profile-manager-local.git
   ```

   Its default branch contains this resume and headline updater. The separate [Naukri applications runner](https://github.com/J4vedskh/naukri-applications-windows) has its own repository, local browser profile, daily application allowance and Windows task.
2. Install **Node.js LTS 24+** using the official Windows MSI from https://nodejs.org/en/download if it is not already installed.
3. Double-click **`setup.cmd`**. With Node already available in your trusted terminal, you can instead run **`npm run setup`**.

The wizard checks prerequisites, opens private rotation/credential windows, validates the settings and build, helps choose an available Windows logon mode, and installs/verifies the native hourly task. No AI, Codex scheduler, npm package installation or test upload is required.

PowerShell 7 is needed for the local forms. If absent, setup offers an explicit install using a verified Microsoft WinGet executable and the official source. If the package manager is unavailable or blocked, install PowerShell 7 from Microsoft manually and rerun. No execution or credential-storage policy is weakened.

Passwords are entered only in local windows. The native task is registered disabled first and enabled only after you confirm that no other scheduler or device is updating this Naukri profile's resume or headline. The separate applications runner can remain scheduled because it applies to jobs and does not update profile content. If a pending or active profile update is detected, setup stops for review. Cancelling a window does not replace a working private configuration.

For **signed-in/locked-screen** operation, no Windows password is stored. **Signed-out** operation is offered only when Windows policy permits it and requires a local Windows account-password prompt. The first profile update is scheduled for the next whole local hour. Windows may make one catch-up attempt when the PC becomes available after a missed run. Only one device or scheduler should update this profile's resume or headline.

Run **`npm run doctor`** for a read-only check of prerequisites, file presence, pending-review status and task metadata. It never prints passwords, headlines or resume contents. Detailed manual steps and recovery instructions are in **[SETUP.md](SETUP.md)**.

Windows can block unsigned PowerShell files extracted from an Internet-marked ZIP. Prefer Git clone or review/unblock the trusted download manually through Windows; setup does not bypass that policy.

## Local commands

| Command | Purpose |
| --- | --- |
| `npm run setup` | Guided private setup and native scheduling |
| `npm run doctor` | Read-only local setup/task diagnostics |
| `npm run update` | One real update using the normal local mode |
| `npm run update:hourly` | One guarded combined rotating update; the native task uses this path |
| `npm run task:status` | Inspect the native task without running it |
| `npm run task:disable` | Stop future native scheduled runs |
| `npm run task:enable` | Enable the installed task after local validation |
| `npm run task:remove` | Remove only this tool's verified native task |
| `npm test` | Offline synthetic tests; no real account update |
| `npm run check-build` | Compare shipped JavaScript with a fresh source build |

## What stays private

The repository contains **code and examples only**. `.env`, `rotation.json`, resume documents, logs, cursor state, scheduling guard records and browser data are excluded. Set credentials and device-specific paths locally after every new checkout. A private GitHub repository is not a place to store passwords.

The local setup forms save private files for your Windows account and SYSTEM. Neither password is embedded in task arguments or source. Windows manages the signed-out task's Windows credential; the updater reads its Naukri credential from the private local `.env` inside a sanitized child process.

## Security and limits

Uploads accept PDF and DOCX up to 10 MiB. DOCX ZIP/XML structure, size, CRC and common active-content checks run before login. Files are not extracted or opened in Word. This is not antivirus scanning or complete OOXML schema validation. The entire original file, including metadata/comments/revisions, is uploaded to Naukri.

Unsafe filename/header characters are sanitized and directory paths are excluded. Windows resume paths must be on the same trusted local drive as Node.js; network shares, device paths and links are unsupported. Do not use untrusted or shared-writable storage.

TLS validation remains enabled and redirects are not followed. Direct connections are the default. An optional private `.naukri-network.json` can enable the Windows-configured proxy for the exact Naukri hosts; see SETUP.md. Arbitrary proxy environment variables remain ignored. Server responses and credentials are not logged. Diagnostics contain only fixed operation/error categories and numeric status codes.

HTTP 200 is the acceptance criterion; check your Naukri profile to confirm the business result. Future Naukri API changes, MFA or CAPTCHA can require maintenance. Never disable safeguards or repeatedly retry an uncertain run. See SETUP.md for guard recovery.

This focused release contains the resume/headline API updater. Experimental browser-based job applications, personal browser profiles, upstream history and workstation audit files are not included. Upstream attribution is in [NOTICE.md](NOTICE.md).

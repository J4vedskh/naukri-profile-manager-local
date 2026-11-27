# Local Naukri resume and headline updater

Updates your own Naukri profile using local Node.js code. **No AI is used by the updater or the native Windows hourly task.** There are no third-party runtime packages to install.

- Upload PDF or DOCX resumes with their original safe filenames.
- Rotate resumes alphabetically from a local folder.
- Rotate multiple headlines independently, in the order you enter them.
- Advance rotation only after a successful run; protect overlapping and uncertain runs.
- Keep passwords, resumes, headlines and state on the device. Profile requests go only to the explicitly allowed Naukri HTTPS endpoints.

## Set up a new Windows device

Read **[SETUP.md](SETUP.md)**. It contains the steps for you or a small coding assistant.

You can tell an assistant:

> Read SETUP.md and follow its local setup steps. Keep all passwords in the local setup windows, never in chat. Use Windows Task Scheduler; do not create an AI automation.

You need Node.js 24 or newer. The optional private setup forms need PowerShell 7; Windows Task Scheduler execution itself uses the Windows-provided PowerShell and Node.js. Codex is not required for running the updater.

```text
npm run rotation:setup
npm run credentials:setup
npm run rotation:check
npm run check
npm run task:install -- --background
npm run task:status
```

The background installation asks for your **Windows account password locally** so Windows can run the task after sign-out. It is not your Naukri password. For signed-in-only execution, omit `--background`; it works while the screen is locked and does not store a Windows password.

The hourly task starts at the next local whole hour. It does not perform an immediate profile update during installation. Keep the computer awake. Use only one active scheduler/device for the same account; disable the old device's task before moving to another device.

## Local commands

| Command | Purpose |
| --- | --- |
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

TLS validation remains enabled. Redirects and proxy routing are not used by the updater. Server responses and credentials are not logged. Diagnostics contain only fixed operation/error categories and numeric status codes.

HTTP 200 is the acceptance criterion; check your Naukri profile to confirm the business result. Future Naukri API changes, MFA or CAPTCHA can require maintenance. Never disable safeguards or repeatedly retry an uncertain run. See SETUP.md for guard recovery.

This focused release contains the resume/headline API updater. Experimental browser-based job applications, personal browser profiles, upstream history and workstation audit files are not included. Upstream attribution is in [NOTICE.md](NOTICE.md).

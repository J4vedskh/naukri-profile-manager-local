# Instructions for a setup assistant

Read `SETUP.md` before acting. Help the user set up this local application; no AI is needed for scheduled execution.

- Never read, print, upload, attach or copy `.env`, `rotation.json`, personal resumes, browser profiles, cookies, tokens or private state into chat or external services. Private local setup windows collect values directly from the user.
- Run commands from this checkout. Check Node 24+ first. Do not install packages: there are no third-party package dependencies.
- Use `npm run credentials:setup` and `npm run rotation:setup` for private input. Safe validation commands may print validity and counts only.
- Use the native Windows task installer. Ask which logon mode the user wants. `--background` requires a local Windows credential prompt; never ask for that password in chat or pass it as a command argument.
- Verify a new task before disabling an old schedule. Do not create Codex/AI/GitHub Actions schedules for routine execution. Do not touch unrelated tasks or automations.
- Never trigger an extra real upload just to test setup without the user's authorization. Registration starts at the next local whole hour.
- On failure, stop retries. Do not remove a guard/lock, loosen permissions, disable TLS verification, switch accounts, or expose raw error/response objects. Follow SETUP.md's manual-review path.
- Before any Git operation that publishes code, inspect the exact staged file list. Private files remain excluded even in a private repository. Keep the MIT license and upstream notice.
- Do not introduce external AI services, telemetry, remote SDK execution or additional endpoints to the runtime.

State the observed validation/task metadata honestly. HTTP 200 is not an independent visual confirmation of the final Naukri profile.

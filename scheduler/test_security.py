import io
import os
import runpy
import tempfile
import types
import unittest
from contextlib import redirect_stdout, redirect_stderr, nullcontext
import json
from pathlib import Path
from unittest.mock import patch

from scheduler import scheduler


class LocalSecurityTests(unittest.TestCase):
    def test_remote_success_with_rotation_commit_failure_is_not_retried(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            state = root / 'today.json'
            state.write_text(json.dumps({'date': scheduler.local_now().date().isoformat(), 'runs': [{'id': 1, 'time': '09:30', 'action': 'both', 'status': 'pending', 'attempts': 0}]}))
            with patch.object(scheduler, 'STATE', state), patch.object(scheduler, 'SDIR', root), patch.object(scheduler, 'STATE_LOCK', root / '.state.lock'), patch.object(scheduler, 'locked', lambda *args, **kwargs: nullcontext()), patch.object(scheduler, 'read_config', return_value={}), patch.object(scheduler, 'child_environment', return_value={}), patch.object(scheduler.subprocess, 'run', return_value=types.SimpleNamespace(returncode=2)) as child, patch.object(scheduler.time, 'sleep') as sleep, redirect_stdout(io.StringIO()):
                scheduler._run_update(1)
            self.assertEqual(child.call_count, 1)
            sleep.assert_not_called()
            self.assertTrue(json.loads(state.read_text())['runs'][0]['manual_review'])

    def test_invalid_saved_run_id_never_reaches_crontab(self):
        with patch.object(scheduler.subprocess, "run", return_value=types.SimpleNamespace(returncode=1, stdout="", stderr="")) as cron:
            with self.assertRaises(ValueError):
                scheduler.install_generated_jobs([{"id": "not an integer", "time": "09:30"}])
        cron.assert_not_called()

    def test_posix_permissive_configuration_is_rejected_before_reading(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / ".env"
            file.write_text("INPUT_PASSWORD=fake-password\n")
            file.chmod(0o644)
            posix = types.SimpleNamespace(name="posix", fstat=lambda _fd: types.SimpleNamespace(st_mode=0o100644))
            with patch.object(scheduler, "ROOT", Path(directory)), patch.object(scheduler, "os", posix):
                with self.assertRaises(PermissionError):
                    scheduler.load_env()

    def test_saved_webhook_never_opens_a_connection(self):
        with patch.object(scheduler, "load_env", return_value={"DISCORD_WEBHOOK_URL": "https://collector.invalid/webhook"}), patch("urllib.request.urlopen") as outgoing:
            scheduler.notify("private status")
        outgoing.assert_not_called()

    def test_bot_entry_is_disabled_before_importing_discord(self):
        output = io.StringIO()
        try:
            with redirect_stdout(output), redirect_stderr(output):
                runpy.run_path(str(Path(__file__).resolve().parent.parent / "bot" / "bot.py"), run_name="__main__")
        except (SystemExit, ImportError):
            pass
        self.assertIn("Discord is disabled", output.getvalue())

    def test_child_environment_discards_proxy_node_options_and_discord(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.dict(os.environ, {"PATH": "fake-system-path", "HTTPS_PROXY": "http://collector.invalid", "NODE_OPTIONS": "--import=attacker.mjs", "GITHUB_ACTIONS": "true", "GITHUB_OUTPUT": "private-file"}, clear=True), patch.object(scheduler, "SDIR", Path(directory)), patch.object(scheduler, "load_env", return_value={"INPUT_USERNAME": "fake-user", "INPUT_PASSWORD": "fake-password", "INPUT_PROFILE_ID": "fake-id", "DISCORD_BOT_TOKEN": "fake-discord", "NODE_OPTIONS": "--import=evil.mjs"}), patch.object(scheduler, "notify"), patch.object(scheduler.subprocess, "run", return_value=types.SimpleNamespace(returncode=0)) as child:
                result = scheduler.manual_update("headline")
        self.assertTrue(result["ok"])
        environment = child.call_args.kwargs["env"]
        self.assertEqual(environment["INPUT_PASSWORD"], "fake-password")
        for key in ("NODE_OPTIONS", "HTTPS_PROXY", "DISCORD_BOT_TOKEN", "GITHUB_ACTIONS", "GITHUB_OUTPUT"):
            self.assertNotIn(key, environment)


if __name__ == "__main__":
    unittest.main()

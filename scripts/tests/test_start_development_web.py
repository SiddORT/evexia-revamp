"""Unit tests for stale EVEXIA Portal Vite port reclamation in start-development-web.sh."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/start-development-web.sh"
PORTAL_DIR = ROOT / "artifacts/evexia-portal"
MOCKUP_DIR = ROOT / "artifacts/mockup-sandbox"


def reserve_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_for_port(port: int, timeout: float = 5.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.05)
    raise TimeoutError(f"Port {port} did not open within {timeout}s")


class StartDevelopmentWebTests(unittest.TestCase):
    def _make_stub_pnpm(self, tmpdir: Path) -> Path:
        stub = tmpdir / "pnpm"
        stub.write_text(
            "#!/bin/sh\n"
            "printf 'STUB_PNPM_LAUNCHED %s\\n' \"$*\"\n"
            "exit 0\n"
        )
        stub.chmod(0o755)
        return tmpdir

    def _make_fake_vite(self, tmpdir: Path, port: int) -> Path:
        fake_vite_dir = tmpdir / "vite" / "bin"
        fake_vite_dir.mkdir(parents=True, exist_ok=True)
        fake_vite = fake_vite_dir / "vite.js"
        fake_vite.write_text(
            "import net from 'node:net';\n"
            f"const server = net.createServer();\n"
            f"server.listen({port}, '127.0.0.1');\n"
            "process.on('SIGTERM', () => server.close(() => process.exit(0)));\n"
        )
        return fake_vite

    def test_reclaims_stale_evexia_portal_vite_process(self):
        port = reserve_free_port()
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            fake_vite = self._make_fake_vite(tmpdir, port)
            stale = subprocess.Popen(
                ["node", str(fake_vite), "--config", "vite.config.js", "--host", "0.0.0.0"],
                cwd=PORTAL_DIR,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            try:
                wait_for_port(port)
                stub_dir = self._make_stub_pnpm(tmpdir)
                env = os.environ.copy()
                env["PORT"] = str(port)
                env["PATH"] = f"{stub_dir}:{env['PATH']}"
                result = subprocess.run(
                    ["sh", str(SCRIPT)],
                    cwd=PORTAL_DIR,
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("STUB_PNPM_LAUNCHED exec vite --config vite.config.js --host 0.0.0.0", result.stdout)
                self.assertIn(f"Stopping stale EVEXIA Portal Vite process {stale.pid} on port {port}.", result.stderr)
                self.assertIsNotNone(stale.wait(timeout=5))
            finally:
                if stale.poll() is None:
                    stale.kill()
                    stale.wait(timeout=5)

    def test_leaves_other_artifact_vite_untouched(self):
        port = reserve_free_port()
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            fake_vite = self._make_fake_vite(tmpdir, port)
            other_vite = subprocess.Popen(
                ["node", str(fake_vite), "dev"],
                cwd=MOCKUP_DIR,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            try:
                wait_for_port(port)
                stub_dir = self._make_stub_pnpm(tmpdir)
                env = os.environ.copy()
                env["PORT"] = str(port)
                env["PATH"] = f"{stub_dir}:{env['PATH']}"
                result = subprocess.run(
                    ["sh", str(SCRIPT)],
                    cwd=PORTAL_DIR,
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn("Stopping stale EVEXIA Portal Vite process", result.stderr)
                self.assertIsNone(other_vite.poll(), "Other artifact Vite listener should not be terminated")
            finally:
                other_vite.terminate()
                other_vite.wait(timeout=5)

    def test_leaves_unrelated_listener_untouched(self):
        port = reserve_free_port()
        unrelated = subprocess.Popen(
            [
                sys.executable,
                "-c",
                (
                    "import socket, time; s = socket.socket(); "
                    "s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); "
                    f"s.bind(('127.0.0.1', {port})); s.listen(1); time.sleep(30)"
                ),
            ],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            wait_for_port(port)
            with tempfile.TemporaryDirectory() as tmp:
                stub_dir = self._make_stub_pnpm(Path(tmp))
                env = os.environ.copy()
                env["PORT"] = str(port)
                env["PATH"] = f"{stub_dir}:{env['PATH']}"
                result = subprocess.run(
                    ["sh", str(SCRIPT)],
                    cwd=PORTAL_DIR,
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn("Stopping stale EVEXIA Portal Vite process", result.stderr)
                self.assertIsNone(unrelated.poll(), "Unrelated listener should not be terminated")
        finally:
            unrelated.terminate()
            unrelated.wait(timeout=5)


if __name__ == "__main__":
    unittest.main()

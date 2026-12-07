"""Approved VPS handoff: create a new procedure; retain historical one intact."""
import ast
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile


def main():
    source = Path("/var/tmp/evexia-account-recovery.n95ie1Zy.py")
    info = source.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
        raise RuntimeError()
    text = source.read_text()

    def change(pattern, replacement):
        nonlocal text
        text, count = re.subn(pattern, lambda _: replacement, text, flags=re.M)
        if count != 1:
            raise RuntimeError()

    values = {
        "OLD": ("9261d1b738cae3bfe44703c8d7e7430909251b3c4b83396a4b4059b9296dbec1", "b96b4d3c2a68e75aac23ae648857100af496d8e56912260c633e7d27eb7588bb"),
        "BASE": ("sha256:417d99db28e0c66716bd633723dbf407698b02d7c97474845a3da27490f90d97", "sha256:5eb666f5de2298e9b3f30943b099b99a635f169ea50e2efad8ca92935eb02b3f"),
        "CANDIDATE": ("sha256:d30fa276061906bf5a5680c70e9a726e81f3bb7dd2fd90ae0bedf113839a8222", "sha256:0c501e8828f21dd84d89f173ff3687d65e1213b6025b44ebb9689730707fc88a"),
        "STARTED": ("2026-12-07T08:22:01.820230783Z", "2026-12-07T10:13:06.450607228Z"),
    }
    for name, prefix in (
        ("BACKUP", "evexia-backend-before-account-recovery-"),
        ("READY", "evexia-backend-account-ready-"),
        ("FALLBACK", "evexia-backend-account-rollback-"),
        ("FAILED", "evexia-backend-account-failed-"),
    ):
        values[name] = (prefix + "9261d1b738ca", prefix + "b96b4d3c2a68")
    for name, (old, new) in values.items():
        change(r"^" + name + r""" = ['"]""" + re.escape(old) + r"""['"]$""", name + " = " + repr(new))
    change(r"^        for name in \(BACKUP, FAILED\):$", "        for name in (BACKUP, READY, FALLBACK, FAILED):")
    for name, old, label, image in (
        ("fallback", "3b6312a92f5f9133909d701d9a402d0a17241e8cc1e1968eb4f54edb4a884069", "FALLBACK", "BASE"),
        ("replacement", "8ce6b429e71ff9ea5a2c06f923cd8ab17690e448f417d2a48d4365629adce611", "READY", "CANDIDATE"),
    ):
        change(
            r"^        " + name + r""" = ['"]""" + old + r"""['"]$""",
            f"        stage = 'prepare_{name}'\n"
            f"        {name} = api('POST', '/containers/create?name=' + {label}, clone({image}))['Id']",
        )
    tree = ast.parse(text)
    functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
    if not {"main", "empty_added_directory", "host_config_matches"} <= functions:
        raise RuntimeError()
    descriptor, destination = tempfile.mkstemp(prefix="evexia-current-account-recovery.", suffix=".py", dir="/var/tmp")
    with os.fdopen(descriptor, "w") as output:
        output.write("# Current target separately approved; historical source retained unchanged.\n" + text)
    print("CURRENT_RECOVERY_SCRIPT=" + destination, flush=True)
    result = subprocess.run(["python3", "-B", destination, "--approve-temporary-workers-off"], cwd="/var/www/admin-uat.allergyevexia.in")
    raise SystemExit(result.returncode)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("CURRENT_RECOVERY_PREPARATION_BLOCKED: retained script missing or different; no activation attempted")
        raise SystemExit(1) from None

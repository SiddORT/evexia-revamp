"""Bounded offline parser protocol. No document is transmitted to an external service."""
import json
import os
from pathlib import Path
import subprocess
import sys
import signal
import tempfile

WORKER = Path(__file__).with_name("allergy_pdf_worker.py")
LIMIT = 10 * 1024 * 1024
MESSAGES = {
    "encrypted_pdf": "Password-protected PDFs are not supported. Upload an unencrypted PDF or enter results manually.",
    "page_limit": "Reports may contain at most 12 pages. Split the report or enter results manually.",
    "unsafe_pdf": "This PDF contains active forms, actions or embedded content. Export a plain, flattened PDF.",
    "invalid_pdf": "Choose a readable PDF document, or use manual entry.",
}


def inspect_pdf(data, *, validate=False):
    if len(data) > LIMIT:
        raise ValueError("Reports may be at most 10 MiB. Choose a smaller PDF or use manual entry.")
    paths = [p for p in sys.path if p and os.path.isabs(p) and os.path.isfile(os.path.join(p, "pypdf", "__init__.py"))]
    try:
        # The parent owns temporary custody, including when the parser is killed.
        # A process group also terminates Poppler/OCR grandchildren on timeout.
        with tempfile.TemporaryDirectory(prefix="allergy-parser-") as directory:
            env = {key: os.environ[key] for key in ("PATH", "LANG", "LC_ALL", "LD_LIBRARY_PATH", "TESSDATA_PREFIX") if key in os.environ}
            env["TMPDIR"] = directory
            with subprocess.Popen([sys.executable, "-I", str(WORKER), *paths, *(["--validate"] if validate else [])],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                start_new_session=True, env=env) as child:
                try:
                    output, _ = child.communicate(data, timeout=10 if validate else 65)
                finally:
                    try:
                        os.killpg(child.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    child.wait()
        if child.returncode or len(output) > 500001:
            raise ValueError()
        result = json.loads(output)
    except (subprocess.TimeoutExpired, OSError, ValueError):
        raise ValueError("Local PDF processing failed or reached its time limit. Use a smaller plain PDF or enter results manually.") from None
    if result.get("error"):
        raise ValueError(MESSAGES.get(result["error"], "PDF could not be safely read within the processing limits. Export a plain PDF or enter results manually."))
    return result

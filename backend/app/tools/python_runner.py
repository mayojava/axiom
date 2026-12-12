"""run_python: let the agent run short Python scripts for calculations, data work and charts.

The code runs in a SEPARATE Python process, so a crash, infinite loop or huge print
can't take down the agent. Safety limits:
- a time limit (TIMEOUT seconds), and a matching CPU-time limit
- working folder = the workspace, so relative paths land there
- a stripped environment: no API keys or tokens are passed to the code
This is NOT a full sandbox: the code can still read your files and use the network.
"""

import os
import resource
import subprocess
import sys
import tempfile
import time

from app.config import WORKSPACE

TIMEOUT = 60          # seconds of wall-clock time before the process is killed
OUTPUT_CHARS = 4000   # how much printed output goes back to the model

# Only these environment variables reach the code. Everything else (OMLX_API_KEY,
# TAVILY_API_KEY, HF_TOKEN, ...) is left out.
SAFE_ENV = ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR")

def __limit_cpu():
    """Runs inside the child process just before the code starts."""
    resource.setrlimit(resource.RLIMIT_CPU, (TIMEOUT, TIMEOUT))

def _snapshot():
    """Every visible workspace file and when it was last changed."""
    files = {}
    for p in WORKSPACE.rglob('*'):
        rel = p.relative_to(WORKSPACE)
        if p.is_file() and not any(part.startswith(".") for part in rel.parts):
            files[str(rel)] = p.stat().st_mtime
    return files

def _trim(text, keep="start"):
    """Keep output short. For errors, the END matters most (it has the actual error)."""
    if len(text) <= OUTPUT_CHARS:
        return text
    if keep == "end":
        return "...[earlier output cut]\n" + text[-OUTPUT_CHARS:]
    return text[:OUTPUT_CHARS] + "\n...[output cut]"

def run_python(code):
    """Run a Python script. Returns what it printed, errors, and files it created or changed."""
    if not code or not code.strip():
        return "ERROR: no code given."

    env = {k: os.environ[k] for k in SAFE_ENV if k in os.environ}
    env.update(
        MPLBACKEND="Agg",             # matplotlib draws to files, never opens a window
        PYTHONDONTWRITEBYTECODE="1",
        PYTHONUNBUFFERED="1",
    )

    # The script lives in a temp file OUTSIDE the workspace, so it never shows up there.
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as f:
        f.write(code)
        script = f.name

    before = _snapshot()
    start = time.perf_counter()
    try:
        proc = subprocess.run(
            [sys.executable, "-I", script],   # -I: isolated mode, ignores PYTHON* env vars
            cwd=WORKSPACE,
            env=env,
            capture_output=True,
            text=True,
            timeout=TIMEOUT,
            preexec_fn=__limit_cpu,
        )
    except subprocess.TimeoutExpired:
        return f"ERROR: the code ran for more than {TIMEOUT}s and was stopped. Make it faster or smaller."
    finally:
        os.unlink(script)
    seconds = time.perf_counter() - start

    after = _snapshot()
    changed = sorted(name for name, mtime in after.items() if before.get(name) != mtime)

    parts = []
    if proc.stdout.strip():
        parts.append(_trim(proc.stdout.strip()))
    if proc.stderr.strip():
        parts.append("stderr:\n" + _trim(proc.stderr.strip(), keep="end"))
    if changed:
        # Filenames here are picked up by the loop's find_images(), so PNG charts show in the UI.
        parts.append("Files created or changed: " + ", ".join(changed))

    body = "\n\n".join(parts) or "(no output — use print() to show results)"
    if proc.returncode in (-9, -24):   # killed by the CPU-time limit (SIGKILL / SIGXCPU)
        return f"ERROR: the code used more than {TIMEOUT}s of CPU and was stopped. Make it faster or smaller."
    if proc.returncode != 0:
        return f"ERROR: the code exited with code {proc.returncode} after {seconds:.1f}s.\n\n{body}"
    return body
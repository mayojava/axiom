#!/usr/bin/env python3
"""Run Axiom's local services in one terminal without extra dependencies."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
import fcntl
import json
import math
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_LOCK = threading.Lock()
STOP_GRACE_SECONDS = 8

# Image engines servers/image_server.py understands (keep in sync with its ENGINES table),
# with the rough first-run download for the start-up message. "none" skips the image server.
IMAGE_ENGINES = {
    "ideogram": "about 38 GB",
    "qwen": "about 30 GB",
    "qwen-turbo": "about 30 GB",
    "none": None,
}
DEFAULT_IMAGE_ENGINE = "ideogram"


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# Every URL below is loopback-only. Do not send local checks through a proxy
# or follow a redirect from an unrelated service to a different host.
LOCAL_HTTP = build_opener(ProxyHandler({}), NoRedirects())


class LaunchError(Exception):
    pass


@dataclass(frozen=True)
class Service:
    name: str
    command: tuple[str, ...]
    cwd: Path
    port: int
    url: str
    env: tuple[tuple[str, str], ...] = ()   # extra environment variables for this service only


@dataclass
class ManagedService:
    service: Service
    process: subprocess.Popen
    reader: threading.Thread
    log_path: Path


@dataclass(frozen=True)
class ProcessInfo:
    pid: int
    parent: int
    group: int
    state: str
    command: str


def process_table() -> dict[int, ProcessInfo]:
    result = subprocess.run(["ps", "-ax", "-o", "pid=,ppid=,pgid=,stat=,command="],
                            capture_output=True, text=True, timeout=5)
    if result.returncode:
        raise LaunchError("Cannot inspect running processes. Run the launcher from a terminal with process-management permission.")
    processes = {}
    for line in result.stdout.splitlines():
        fields = line.strip().split(None, 4)
        if len(fields) == 5:
            pid, parent, group, state, command = fields
            processes[int(pid)] = ProcessInfo(int(pid), int(parent), int(group), state, command)
    return processes


def descendants(roots: set[int], processes: dict[int, ProcessInfo]) -> set[int]:
    found = set(roots)
    while True:
        children = {pid for pid, proc in processes.items() if proc.parent in found}
        if children <= found:
            return found
        found.update(children)


def signal_processes(pids: set[int], groups: set[int], sig: int) -> None:
    for group in groups:
        if group == os.getpgrp():
            raise LaunchError("Refusing to stop the launcher's own process group.")
        try:
            os.killpg(group, sig)
        except ProcessLookupError:
            pass
    for pid in pids:
        if pid == os.getpid():
            continue
        try:
            if os.getpgid(pid) not in groups:
                os.kill(pid, sig)
        except ProcessLookupError:
            pass


def stop_processes(pids: set[int], groups: set[int], children=()) -> None:
    """Stop owned process trees, including children outliving their parent."""
    def remaining():
        for child in children:
            child.poll()  # Reap our direct children before checking for remaining work.
        table = process_table()
        pids.update(descendants(pids, table))
        return {pid for pid, proc in table.items()
                if (pid in pids or proc.group in groups) and not proc.state.startswith("Z")}

    signal_processes(pids, groups, signal.SIGTERM)
    deadline = time.monotonic() + STOP_GRACE_SECONDS
    while remaining() and time.monotonic() < deadline:
        time.sleep(.1)
    left = remaining()
    if left:
        signal_processes(left, groups, signal.SIGKILL)
        deadline = time.monotonic() + 3
        while remaining() and time.monotonic() < deadline:
            time.sleep(.1)
        if remaining():
            raise LaunchError("Some Axiom processes could not be stopped. Check process permissions.")
    for child in children:
        child.wait(timeout=3)


@contextmanager
def finish_registering_process():
    """Handle Ctrl+C after Popen returns and its process is registered for cleanup."""
    pending = []
    previous = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
    try:
        for sig in previous:
            signal.signal(sig, lambda signum, _frame: pending.append(signum))
        yield
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)
        if pending:
            if pending[0] == signal.SIGINT:
                raise KeyboardInterrupt
            raise SystemExit(128 + pending[0])


def output(name: str, message: str) -> None:
    with OUTPUT_LOCK:
        print(f"[{name}] {message}", flush=True)


def acquire_lock(log_dir: Path):
    log_dir.mkdir(parents=True, exist_ok=True)
    lock = (log_dir / "launcher.lock").open("a+", encoding="utf-8")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as error:
        lock.close()
        raise LaunchError("Another Axiom launcher is already running. Use its terminal, or stop it with Ctrl+C first.") from error
    lock.seek(0)
    lock.truncate()
    lock.write(str(os.getpid()))
    lock.flush()
    return lock


def services(root: Path = ROOT, image_engine: str = DEFAULT_IMAGE_ENGINE) -> list[Service]:
    specs = [
        Service("backend", (str(root / "backend/.venv/bin/python"), "-m", "uvicorn",
                            "app.main:app", "--host", "127.0.0.1", "--port", "8080"),
                root / "backend", 8080, "http://127.0.0.1:8080"),
        Service("frontend", (shutil.which("npm") or "npm", "run", "dev", "--",
                             "--host", "localhost", "--port", "5173", "--strictPort"),
                root / "frontend", 5173, "http://localhost:5173"),
    ]
    if image_engine != "none":
        specs.append(Service("image", (str(root / "servers/.venv/bin/python"), "-m", "uvicorn",
                                       "image_server:app", "--host", "127.0.0.1", "--port", "8001"),
                             root / "servers", 8001, "http://127.0.0.1:8001",
                             env=(("IMAGE_ENGINE", image_engine),)))
    return specs


def request(url: str, *, as_json: bool = True):
    try:
        with LOCAL_HTTP.open(url, timeout=1.5) as response:
            if response.status != 200:
                return None
            data = response.read(131073)
            if len(data) > 131072:
                return None
            text = data.decode("utf-8")
            return json.loads(text) if as_json else text
    except (OSError, HTTPError, URLError, ValueError):
        return None


def port_in_use(port: int) -> bool:
    for host in ("127.0.0.1", "::1"):
        try:
            with socket.create_connection((host, port), timeout=0.25):
                return True
        except OSError:
            pass
    return False


def is_ours(service: Service) -> bool:
    if service.name == "frontend":
        body = request(service.url, as_json=False)
        return isinstance(body, str) and "<title>Axiom</title>" in body and "/src/main.tsx" in body
    if service.name == "backend":
        body = request(service.url + "/")
        return isinstance(body, dict) and body.get("name") == "Axiom API"
    body = request(service.url + "/openapi.json")
    return isinstance(body, dict) and body.get("info", {}).get("title") == "Axiom image server"


def is_ready(service: Service) -> bool:
    if service.name != "image":
        return is_ours(service)
    body = request(service.url + "/health")
    return isinstance(body, dict) and body.get("ready") is True


def matches_command(service: Service, command: str) -> bool:
    if service.name == "frontend":
        return bool(re.search(r"(?:^|[ /])vite(?:[ /]|$)|\bnpm run dev\b|node_modules/vite/", command))
    module = "app.main:app" if service.name == "backend" else "image_server:app"
    return "uvicorn" in command and bool(re.search(r"(?:^|\s)" + re.escape(module) + r"(?:\s|$)", command))


def existing_services(specs: list[Service]) -> dict[str, set[int]]:
    table = process_table()
    existing = {}
    for service in specs:
        expected = service.cwd.resolve()
        # This also finds an image server still loading weights before it binds a port.
        owned = {pid for pid, proc in table.items()
                 if matches_command(service, proc.command) and process_cwd(pid) == expected}
        if port_in_use(service.port):
            listeners = listening_pids(service.port)
            if not listeners or any(process_cwd(pid) != expected for pid in listeners):
                raise LaunchError(f"Cannot verify ownership of {service.name} on port {service.port}. Nothing was stopped.")
            if not is_ours(service) and not listeners <= owned:
                raise LaunchError(f"Port {service.port} is occupied by another service. Nothing was stopped.")
            owned.update(listeners)
        if owned:
            existing[service.name] = owned
    return existing


def listening_pids(port: int) -> set[int]:
    result = subprocess.run(
        ["lsof", "-nP", "-t", "-a", f"-iTCP:{port}", "-sTCP:LISTEN"],
        capture_output=True, text=True, timeout=5,
    )
    return {int(line) for line in result.stdout.splitlines() if line.isdigit()}


def process_cwd(pid: int) -> Path | None:
    proc = Path(f"/proc/{pid}/cwd")
    if proc.exists():
        return proc.resolve()
    result = subprocess.run(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"],
                            capture_output=True, text=True, timeout=5)
    return next((Path(line[1:]).resolve() for line in result.stdout.splitlines()
                 if line.startswith("n/")), None)


def stop_existing_services(specs: list[Service]) -> None:
    existing = existing_services(specs)  # Verify all three before stopping anything.
    if not existing:
        return
    table = process_table()
    roots = set().union(*existing.values())
    owned = descendants(roots, table)
    # Include npm's group when Vite is a child, but only when its leader is verified.
    groups = {table[pid].group for pid in roots if pid in table and table[pid].group in roots}
    output("launcher", f"Stopping old {', '.join(existing)} processes before a fresh start.")
    stop_processes(owned, groups)
    for service in specs:
        if port_in_use(service.port):
            raise LaunchError(f"Port {service.port} is still occupied after stopping {service.name}.")


def check_environment(specs: list[Service], existing: dict[str, set[int]]) -> None:
    if not shutil.which("lsof") or not shutil.which("ps"):
        raise LaunchError("Install lsof and ps so the launcher can identify and stop Axiom services.")
    for service in specs:
        if service.name in existing:
            output("check", f"{service.name}: already running; will stop it and start fresh")
        if not service.cwd.is_dir():
            raise LaunchError(f"Missing directory: {service.cwd}")
        if service.name == "frontend":
            if not shutil.which("npm") or not shutil.which("node"):
                raise LaunchError("Install Node.js and npm before starting the frontend.")
            if not (service.cwd / "node_modules/vite/bin/vite.js").is_file():
                raise LaunchError(f"Frontend dependencies are missing. Run: cd {shlex.quote(str(service.cwd))} && npm ci")
        else:
            python = Path(service.command[0])
            if not python.is_file():
                raise LaunchError(
                    f"Missing {service.name} virtual environment. Run:\n"
                    f"  python3 -m venv {shlex.quote(str(service.cwd / '.venv'))}\n"
                    f"  {shlex.quote(str(python))} -m pip install -r {shlex.quote(str(service.cwd / 'requirements.txt'))}"
                )
            modules = (["uvicorn", "fastapi", "dotenv", "openai", "socksio"]
                       if service.name == "backend" else
                       ["uvicorn", "fastapi", "torch", "torchvision", "diffusers", "transformers", "accelerate", "PIL", "socksio"])
            probe = (
                "import importlib.util,sys; "
                f"missing=[name for name in {modules!r} if importlib.util.find_spec(name) is None]; "
                "print(', '.join(missing)); sys.exit(bool(missing))"
            )
            try:
                result = subprocess.run([str(python), "-c", probe], cwd=service.cwd,
                                        capture_output=True, text=True, timeout=20)
            except (OSError, subprocess.TimeoutExpired) as error:
                raise LaunchError(f"Cannot use {python}: {error}") from error
            if result.returncode:
                raise LaunchError(
                    f"{service.name} dependencies are missing or broken: "
                    f"{result.stdout.strip() or result.stderr.strip()}\n"
                    f"Run: {shlex.quote(str(python))} -m pip install -r "
                    f"{shlex.quote(str(service.cwd / 'requirements.txt'))}"
                )
            if service.name == "backend":
                try:
                    config = subprocess.run([str(python), "-c", "from app.main import app"],
                                            cwd=service.cwd, capture_output=True, text=True, timeout=30)
                except (OSError, subprocess.TimeoutExpired) as error:
                    raise LaunchError(f"Backend initialization check failed: {error}") from error
                if config.returncode:
                    detail = config.stderr.strip().splitlines()[-1:] or ["Unknown error"]
                    raise LaunchError(f"Backend initialization failed: {detail[0]}\nCheck backend/.env and backend/requirements.txt.")
        output("check", f"{service.name}: environment OK")


class Launcher:
    def __init__(self, specs: list[Service], log_dir: Path, timeout: float = 0):
        self.specs = specs
        self.log_dir = log_dir
        self.timeout = timeout
        self.managed: list[ManagedService] = []

    def start(self) -> None:
        stop_existing_services(self.specs)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        for service in self.specs:
            path = self.log_dir / f"{service.name}.log"
            log = path.open("a", encoding="utf-8", buffering=1)
            log.write(f"\n--- Started {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n")
            try:
                with finish_registering_process():
                    process = subprocess.Popen(service.command, cwd=service.cwd,
                                               env={**os.environ, "PYTHONUNBUFFERED": "1", **dict(service.env)},
                                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                               text=True, encoding="utf-8", errors="replace", bufsize=1,
                                               start_new_session=True)
                    reader = threading.Thread(target=self._read_output, args=(service, process, log), daemon=True)
                    self.managed.append(ManagedService(service, process, reader, path))
                    reader.start()
            except OSError as error:
                log.close()
                raise LaunchError(f"Could not start {service.name}: {error}") from error
            output("launcher", f"Started {service.name} (PID {process.pid}); log: {path}")

    @staticmethod
    def _read_output(service, process, log):
        try:
            if process.stdout:
                for line in process.stdout:
                    log.write(line)
                    output(service.name, line.rstrip("\r\n"))
        finally:
            log.close()
            if process.stdout:
                process.stdout.close()

    def check_processes(self) -> None:
        for child in self.managed:
            code = child.process.poll()
            if code is not None:
                raise LaunchError(f"{child.service.name} exited unexpectedly (code {code}). See {child.log_path}")

    def wait_until_ready(self) -> None:
        waiting = {service.name for service in self.specs}
        started = last_update = time.monotonic()
        while waiting:
            self.check_processes()
            for service in self.specs:
                if service.name in waiting and is_ready(service):
                    waiting.remove(service.name)
                    output("ready", f"{service.name}: {service.url}")
            if not waiting:
                return
            elapsed = time.monotonic() - started
            if self.timeout and elapsed >= self.timeout:
                raise LaunchError(f"Startup timed out waiting for {', '.join(sorted(waiting))}. Check {self.log_dir}")
            if time.monotonic() - last_update >= 15:
                output("launcher", f"Waiting for {', '.join(sorted(waiting))} ({elapsed:.0f}s). Image model loading can take several minutes.")
                last_update = time.monotonic()
            time.sleep(0.5)

    def monitor(self) -> None:
        while True:
            self.check_processes()
            time.sleep(0.5)

    def stop(self) -> None:
        if not self.managed:
            return
        roots = {child.process.pid for child in self.managed}
        owned = descendants(roots, process_table())
        stop_processes(owned, roots, [child.process for child in self.managed])
        for child in self.managed:
            child.reader.join(timeout=1)
        self.managed.clear()


def interrupted(signum, _frame):
    raise SystemExit(128 + signum)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check environments and ports without loading the image model.")
    parser.add_argument("--timeout", type=float, default=0, metavar="SECONDS", help="Optional startup deadline; default waits for the image model without a time limit.")
    parser.add_argument("--image", choices=list(IMAGE_ENGINES),
                        default=os.environ.get("IMAGE_ENGINE", DEFAULT_IMAGE_ENGINE),
                        help="Image model to run (default: $IMAGE_ENGINE or ideogram). 'none' skips the image server to save memory.")
    args = parser.parse_args(argv)
    if args.image not in IMAGE_ENGINES:   # an invalid $IMAGE_ENGINE bypasses argparse's choices check
        parser.error(f"IMAGE_ENGINE must be one of {', '.join(IMAGE_ENGINES)}, not {args.image!r}")
    if not math.isfinite(args.timeout) or args.timeout < 0:
        parser.error("--timeout must be zero or positive")
    launcher = None
    lock = None
    original_handlers = {}
    try:
        if not args.check:
            lock = acquire_lock(ROOT / ".logs")
        specs = services(image_engine=args.image)
        # With --image none, an image server left over from a previous run should still be
        # found and stopped, so its memory is actually freed.
        image_spec = None
        if args.image == "none":
            image_spec = next(s for s in services(image_engine=DEFAULT_IMAGE_ENGINE) if s.name == "image")
        existing = existing_services(specs + ([image_spec] if image_spec else []))
        check_environment(specs, existing)
        if args.check:
            output("launcher", "Checks passed. No services started and no image model loaded.")
            return 0
        original_handlers = {sig: signal.getsignal(sig) for sig in
                             (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
        signal.signal(signal.SIGTERM, interrupted)
        signal.signal(signal.SIGHUP, interrupted)
        if image_spec and "image" in existing:
            stop_existing_services([image_spec])
        launcher = Launcher(specs, ROOT / ".logs", args.timeout)
        names = ", ".join(s.name for s in specs)
        output("launcher", f"Starting Axiom services fresh: {names}. Press Ctrl+C to stop all of them.")
        if args.image == "none":
            output("launcher", "Image server skipped (--image none): generate_image will report it's unavailable.")
        else:
            output("launcher", f"Image engine: {args.image}. First run may download {IMAGE_ENGINES[args.image]}; "
                               "later runs use the model cache.")
        launcher.start()
        launcher.wait_until_ready()
        output("launcher", "Axiom is ready: http://localhost:5173")
        output("launcher", f"Logs: {launcher.log_dir}")
        health = request("http://127.0.0.1:8080/health")
        if isinstance(health, dict) and not health.get("servers", {}).get("qwen", {}).get("up"):
            output("launcher", "Qwen/oMLX is not available. Start it separately to enable chat; this script manages the frontend, API, and image server.")
        launcher.monitor()
    except KeyboardInterrupt:
        output("launcher", "Stopping Axiom…")
        return 130
    except (LaunchError, OSError, subprocess.TimeoutExpired) as error:
        output("error", str(error))
        return 1
    finally:
        # A second Ctrl+C must not interrupt cleanup and leave model processes behind.
        for sig in original_handlers:
            signal.signal(sig, signal.SIG_IGN)
        try:
            if launcher:
                launcher.stop()
                output("launcher", f"Stopped {', '.join(s.name for s in launcher.specs)} and their child processes.")
        finally:
            if lock:
                lock.close()
            for sig, handler in original_handlers.items():
                signal.signal(sig, handler)
    return 0


if __name__ == "__main__":
    sys.exit(main())

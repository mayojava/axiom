"""Exercise the launcher with tiny local servers, never real model weights."""

from __future__ import annotations

import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from scripts import start


FAKE_SERVER = '''
import json, os, signal, subprocess, sys, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
port, kind, delay = int(sys.argv[1]), sys.argv[2], float(sys.argv[3])
pidfile = Path(sys.argv[4])
pidfile.write_text(str(os.getpid()))
if len(sys.argv) > 5 and sys.argv[5] == 'child':
    childfile = str(pidfile) + '.child'
    child = subprocess.Popen([sys.executable, '-c',
        'import os,time; from pathlib import Path; Path(' + repr(childfile) + ').write_text(str(os.getpid())); time.sleep(120)'])
    def stop(*args):
        child.wait(timeout=3)
        sys.exit(0)
    signal.signal(signal.SIGTERM, stop)
    while not Path(childfile).exists():
        time.sleep(.01)
started = time.monotonic()
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/openapi.json':
            body = json.dumps({'info': {'title': 'Axiom image server' if kind == 'image' else 'Other app'}})
        elif self.path == '/health':
            body = json.dumps({'ready': time.monotonic() - started >= delay})
        elif kind == 'frontend':
            body = '<title>Axiom</title><script src="/src/main.tsx"></script>'
        else:
            body = json.dumps({'name': 'Axiom API' if kind == 'backend' else 'Other app'})
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body.encode())
    def log_message(self, *args):
        pass
server = HTTPServer(('127.0.0.1', port), Handler)
print('fixture-ready', flush=True)
server.serve_forever()
'''


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_for(predicate, timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.03)
    raise AssertionError("Timed out waiting for fixture")


class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="axiom launcher test ")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.quiet = patch.object(start, "output")
        self.quiet.start()
        self.addCleanup(self.quiet.stop)
        self.ports = set()

    def service(self, name="backend", delay=0, kind=None, child=False):
        port = free_port()
        while port in self.ports:
            port = free_port()
        self.ports.add(port)
        return start.Service(name, (sys.executable, "-u", "-c", FAKE_SERVER,
                                    str(port), kind or name, str(delay), str(self.root / f"{name}-{port}.pid"),
                                    "child" if child else ""),
                             self.root, port, f"http://127.0.0.1:{port}")

    def launcher(self, specs, timeout=5):
        runner = start.Launcher(specs, self.root / "logs", timeout)
        self.addCleanup(runner.stop)
        return runner

    def external(self, service, wait_for_port=True):
        process = subprocess.Popen(service.command, cwd=service.cwd,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=True)
        def cleanup():
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=5)
        self.addCleanup(cleanup)
        if wait_for_port:
            wait_for(lambda: start.port_in_use(service.port))
        return process

    def test_all_three_services_ready_logs_and_shutdown(self):
        specs = [self.service("backend"), self.service("frontend"), self.service("image", delay=.6)]
        runner = self.launcher(specs)
        runner.start()
        children = [child.process for child in runner.managed]
        runner.wait_until_ready()
        self.assertTrue(all(start.is_ready(service) for service in specs))
        for service in specs:
            wait_for(lambda s=service: "fixture-ready" in (runner.log_dir / f"{s.name}.log").read_text())
        runner.stop()
        self.assertTrue(all(process.poll() is not None for process in children))
        self.assertTrue(all(not start.port_in_use(service.port) for service in specs))

    def test_all_existing_services_replaced_and_replacements_stopped(self):
        specs = [self.service("backend"), self.service("frontend"), self.service("image")]
        old = [self.external(service) for service in specs]
        existing = start.existing_services(specs)
        self.assertEqual(set(existing), {"backend", "frontend", "image"})
        runner = self.launcher(specs)
        runner.start()
        runner.wait_until_ready()
        for process in old:
            process.wait(timeout=5)
        self.assertEqual(len(runner.managed), 3)
        new = [child.process for child in runner.managed]
        self.assertTrue({p.pid for p in old}.isdisjoint({p.pid for p in new}))
        runner.stop()
        self.assertTrue(all(process.poll() is not None for process in new))
        self.assertTrue(all(not start.port_in_use(service.port) for service in specs))

    def test_existing_backend_replaced_and_new_backend_stopped(self):
        service = self.service()
        old = self.external(service)
        runner = self.launcher([service])
        runner.start()
        runner.wait_until_ready()
        old.wait(timeout=5)
        new = runner.managed[0].process
        self.assertNotEqual(old.pid, new.pid)
        runner.stop()
        self.assertIsNotNone(new.poll())
        self.assertFalse(start.port_in_use(service.port))

    def test_backend_disappearing_after_preflight_is_still_started(self):
        service = self.service()
        old = self.external(service)
        start.existing_services([service])
        old.terminate()
        old.wait(timeout=5)
        runner = self.launcher([service])
        runner.start()
        runner.wait_until_ready()
        self.assertEqual(len(runner.managed), 1)

    def test_backend_from_other_checkout_is_not_killed(self):
        service = self.service()
        old = self.external(service)
        different = self.root / "other-checkout"
        different.mkdir()
        spec = start.Service(service.name, service.command, different, service.port, service.url)
        runner = self.launcher([spec])
        with self.assertRaisesRegex(start.LaunchError, "verify ownership"):
            runner.start()
        self.assertIsNone(old.poll())

    def test_check_does_not_stop_existing_backend(self):
        specs = [self.service("backend"), self.service("frontend"), self.service("image")]
        processes = [self.external(service) for service in specs]
        with patch.object(start, "ROOT", self.root), patch.object(start, "services", return_value=specs), patch.object(start, "check_environment"):
            self.assertEqual(start.main(["--check"]), 0)
        self.assertTrue(all(process.poll() is None for process in processes))

    def test_all_ports_checked_before_stopping_any_service(self):
        specs = [self.service("backend"), self.service("image", kind="other")]
        processes = [self.external(service) for service in specs]
        with self.assertRaisesRegex(start.LaunchError, "another service"):
            self.launcher(specs).start()
        self.assertTrue(all(process.poll() is None for process in processes))

    def test_loading_image_server_without_open_port_is_replaced(self):
        service = self.service("image")
        marker = self.root / "loading"
        code = f"import time; from pathlib import Path; Path({str(marker)!r}).touch(); time.sleep(120)"
        loading = start.Service("image", (sys.executable, "-c", code, "uvicorn", "image_server:app"),
                                self.root, service.port, service.url)
        old = self.external(loading, wait_for_port=False)
        wait_for(marker.exists)
        self.assertFalse(start.port_in_use(service.port))
        runner = self.launcher([service])
        runner.start()
        runner.wait_until_ready()
        old.wait(timeout=5)
        self.assertTrue(start.is_ready(service))

    def test_unrelated_service_is_not_stopped(self):
        service = self.service(kind="other")
        process = self.external(service)
        with self.assertRaisesRegex(start.LaunchError, "occupied"):
            start.existing_services([service])
        with self.assertRaisesRegex(start.LaunchError, "another service"):
            start.stop_existing_services([service])
        self.assertIsNone(process.poll())

    def test_startup_failure_is_reported_with_log_path(self):
        service = start.Service("backend", (sys.executable, "-u", "-c", "print('startup failed'); raise SystemExit(7)"),
                                self.root, free_port(), "http://127.0.0.1:1")
        runner = self.launcher([service])
        runner.start()
        runner.managed[0].process.wait(timeout=5)
        with self.assertRaisesRegex(start.LaunchError, r"code 7.*backend.log"):
            runner.wait_until_ready()

    def test_image_readiness_timeout(self):
        service = self.service("image", delay=60)
        runner = self.launcher([service], timeout=.2)
        runner.start()
        with self.assertRaisesRegex(start.LaunchError, "timed out waiting for image"):
            runner.wait_until_ready()

    def test_shutdown_also_signals_grandchildren(self):
        marker = self.root / "child-stopped"
        ready = self.root / "child-ready"
        child_code = (
            "import signal,time,sys; from pathlib import Path\n"
            f"def stop(*args): Path({str(marker)!r}).touch(); sys.exit(0)\n"
            "signal.signal(signal.SIGTERM,stop)\n"
            f"Path({str(ready)!r}).touch()\n"
            "while True: time.sleep(.1)\n"
        )
        parent_code = (
            "import signal,subprocess,sys,time\n"
            f"child=subprocess.Popen([sys.executable,'-c',{child_code!r}])\n"
            "def stop(*args): child.wait(timeout=3); sys.exit(0)\n"
            "signal.signal(signal.SIGTERM,stop)\n"
            "while True: time.sleep(.1)\n"
        )
        service = start.Service("frontend", (sys.executable, "-u", "-c", parent_code), self.root, free_port(), "http://127.0.0.1:1")
        runner = self.launcher([service])
        runner.start()
        wait_for(ready.exists)
        runner.stop()
        self.assertTrue(marker.exists(), "The child process did not receive shutdown")

    def test_duplicate_launcher_lock_is_released(self):
        first = start.acquire_lock(self.root)
        try:
            with self.assertRaisesRegex(start.LaunchError, "already running"):
                start.acquire_lock(self.root)
        finally:
            first.close()
        start.acquire_lock(self.root).close()

    def test_main_cleans_up_on_startup_timeout(self):
        service = self.service("image", delay=60)
        original_signals = {sig: signal.getsignal(sig) for sig in (signal.SIGTERM, signal.SIGHUP)}
        with patch.object(start, "ROOT", self.root), patch.object(start, "services", return_value=[service]), patch.object(start, "check_environment"):
            self.assertEqual(start.main(["--timeout", ".2"]), 1)
        self.assertFalse(start.port_in_use(service.port))
        start.acquire_lock(self.root / ".logs").close()
        for sig, handler in original_signals.items():
            self.assertEqual(signal.getsignal(sig), handler)

    def test_ctrl_c_cleans_up_and_releases_lock(self):
        specs = [self.service("backend"), self.service("frontend"), self.service("image")]
        runner = self.launcher(specs)
        original_start = start.Launcher.start

        def launch_then_interrupt(instance):
            original_start(instance)
            runner.managed = instance.managed
            instance.wait_until_ready()
            os.kill(os.getpid(), signal.SIGINT)

        with patch.object(start, "ROOT", self.root), patch.object(start, "services", return_value=specs), patch.object(start, "check_environment"), patch.object(start.Launcher, "start", launch_then_interrupt):
            self.assertEqual(start.main([]), 130)
        self.assertTrue(all(not start.port_in_use(service.port) for service in specs))
        start.acquire_lock(self.root / ".logs").close()

    def test_termination_signal_cleans_up_backend(self):
        service = self.service()
        with patch.object(start, "ROOT", self.root), patch.object(start, "services", return_value=[service]), patch.object(start, "check_environment"), patch.object(start.Launcher, "monitor", side_effect=lambda: os.kill(os.getpid(), signal.SIGTERM)):
            with self.assertRaises(SystemExit) as stopped:
                start.main([])
        self.assertEqual(stopped.exception.code, 128 + signal.SIGTERM)
        self.assertFalse(start.port_in_use(service.port))
        start.acquire_lock(self.root / ".logs").close()

    def test_runtime_failure_stops_all_started_services(self):
        specs = [self.service("backend"), self.service("frontend"), self.service("image")]
        with patch.object(start, "ROOT", self.root), patch.object(start, "services", return_value=specs), patch.object(start, "check_environment"), patch.object(start.Launcher, "monitor", side_effect=start.LaunchError("fixture crashed")):
            self.assertEqual(start.main([]), 1)
        self.assertTrue(all(not start.port_in_use(service.port) for service in specs))

    def test_ctrl_c_during_process_registration_still_cleans_up(self):
        service = self.service()
        original_popen = subprocess.Popen
        spawned = []

        def interrupt_after_spawn(*args, **kwargs):
            process = original_popen(*args, **kwargs)
            if args[0] == service.command:
                spawned.append(process)
                os.kill(os.getpid(), signal.SIGINT)
            return process

        with patch.object(start, "ROOT", self.root), patch.object(start, "services", return_value=[service]), patch.object(start, "check_environment"), patch.object(start.subprocess, "Popen", side_effect=interrupt_after_spawn):
            self.assertEqual(start.main([]), 130)
        self.assertFalse(start.port_in_use(service.port))
        self.assertEqual(len(spawned), 1)
        self.assertIsNotNone(spawned[0].poll())

    def test_stubborn_detached_child_is_force_stopped_after_parent_exits(self):
        marker = self.root / "stubborn-child.pid"
        child_code = (
            "import os,signal,time; from pathlib import Path; "
            "signal.signal(signal.SIGTERM,signal.SIG_IGN); "
            f"Path({str(marker)!r}).write_text(str(os.getpid())); time.sleep(120)"
        )
        parent_code = (
            "import subprocess,sys,time; "
            f"subprocess.Popen([sys.executable,'-c',{child_code!r}],start_new_session=True); "
            "time.sleep(120)"
        )
        service = start.Service("image", (sys.executable, "-c", parent_code), self.root, free_port(), "http://127.0.0.1:1")
        runner = self.launcher([service])
        runner.start()
        wait_for(marker.exists)
        child_pid = int(marker.read_text())
        with patch.object(start, "STOP_GRACE_SECONDS", .2):
            runner.stop()
        table = start.process_table()
        self.assertTrue(child_pid not in table or table[child_pid].state.startswith("Z"))

    def test_real_launcher_sigint_stops_all_services_and_workers(self):
        specs = [self.service(name, child=True) for name in ("backend", "frontend", "image")]
        harness = self.root / "run-launcher.py"
        spec_code = ",\n".join(
            f"start.Service({s.name!r}, {s.command!r}, Path({str(s.cwd)!r}), {s.port}, {s.url!r})"
            for s in specs
        )
        harness.write_text(
            "import sys\nfrom pathlib import Path\n"
            f"sys.path.insert(0, {str(start.ROOT)!r})\nfrom scripts import start\n"
            f"start.ROOT=Path({str(self.root)!r})\n"
            f"start.services=lambda **kwargs: [{spec_code}]\n"
            "start.check_environment=lambda *args: None\n"
            "sys.exit(start.main())\n"
        )
        log_path = self.root / "launcher-output.log"
        pid_paths = [Path(service.command[-2]) for service in specs]
        pid_paths += [Path(str(file) + ".child") for file in pid_paths]
        with log_path.open("w") as log:
            process = subprocess.Popen([sys.executable, str(harness)], cwd=self.root,
                                       stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                wait_for(lambda: all(start.is_ready(service) for service in specs), timeout=12)
                pids = {int(file.read_text()) for file in pid_paths}
                self.assertEqual(len(pids), 6)
                process.send_signal(signal.SIGINT)
                self.assertEqual(process.wait(timeout=15), 130, log_path.read_text())
                self.assertTrue(all(not start.port_in_use(service.port) for service in specs))
                self.assertTrue(pids.isdisjoint(start.process_table()))
                start.acquire_lock(self.root / ".logs").close()
            finally:
                try:
                    if process.poll() is None:
                        process.terminate()
                        process.wait(timeout=15)
                finally:
                    # Keep a failing regression test from leaving its fixtures behind.
                    for file in pid_paths:
                        if file.exists() and file.read_text().strip().isdigit():
                            pid = int(file.read_text())
                            if start.process_cwd(pid) == self.root.resolve():
                                try:
                                    os.kill(pid, signal.SIGKILL)
                                except ProcessLookupError:
                                    pass


if __name__ == "__main__":
    unittest.main()

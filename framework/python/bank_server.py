"""A Playground Bank server of the Python suite's own (md/plans/ui-only-tests-plan.md, B3).

The same idea as framework/helpers/bankServer.ts: server.js on a port the
system hands out (never 4173, which the Playwright suite frees before it runs,
and never a fixed port that Node's fetch might refuse), on PGlite in memory
(DATABASE_URL is removed, so Neon is never touched), waited for until
/api/bank/status answers, and stopped at the end.
"""

# Paths, the environment, sockets, child processes, time, and plain HTTP.
import os
import socket
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

# The repository root, two folders up from framework/python.
ROOT = Path(__file__).resolve().parents[2]
# The server's own output, replaced on every run.
LOG = ROOT / ".artifacts" / "python" / "bank-server.log"
# How long the bank may take to start (PGlite, the migrations, the demo data).
START_TIMEOUT_S = 60


# A port the system says is free right now.
def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class BankServer:
    """One running bank: its address, and how to stop it."""

    # Starts server.js on a free port and waits until the bank answers.
    def __init__(self) -> None:
        self.port = free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        # This process's settings, minus the database and tracing, on 127.0.0.1.
        env = dict(os.environ, HOST="127.0.0.1")
        env.pop("DATABASE_URL", None)
        env.pop("OTEL_EXPORTER_OTLP_ENDPOINT", None)
        # Its output goes to a file, so a full pipe can never stall it.
        LOG.parent.mkdir(parents=True, exist_ok=True)
        self._log = LOG.open("w", encoding="utf-8")
        self._process = subprocess.Popen(
            ["node", "server.js", str(self.port)],
            cwd=ROOT,
            env=env,
            stdout=self._log,
            stderr=subprocess.STDOUT,
        )
        self._wait_until_ready()

    # Asks /api/bank/status until it answers 200, or gives up with the log.
    def _wait_until_ready(self) -> None:
        deadline = time.monotonic() + START_TIMEOUT_S
        while time.monotonic() < deadline:
            if self._process.poll() is not None:
                raise RuntimeError(
                    f"the bank server exited while starting:\n{self._tail()}"
                )
            try:
                with urllib.request.urlopen(
                    f"{self.base_url}/api/bank/status", timeout=2
                ) as answer:
                    if answer.status == 200:
                        return
            except (urllib.error.URLError, ConnectionError, TimeoutError):
                pass  # Not listening yet.
            time.sleep(0.25)
        self.stop()
        raise RuntimeError(
            f"the bank server did not start in {START_TIMEOUT_S} s:\n{self._tail()}"
        )

    # The end of what the server printed, for an error message.
    def _tail(self) -> str:
        self._log.flush()
        return LOG.read_text(encoding="utf-8")[-800:]

    # Stops the server and waits for it to be gone.
    def stop(self) -> None:
        if self._process.poll() is None:
            self._process.terminate()
            try:
                self._process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self._process.kill()
                self._process.wait()
        self._log.close()

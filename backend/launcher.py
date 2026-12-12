"""Start and inspect Avid's local Windows services from one console."""

import argparse
import ctypes
import os
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import webbrowser
from collections.abc import Callable
from ctypes import wintypes
from dataclasses import dataclass
from pathlib import Path
from queue import Empty, Queue
from urllib.parse import urlsplit

import httpx

from app.config import Settings

BACKEND = Path(__file__).resolve().parent
PROJECT = BACKEND.parent
RUNTIME = PROJECT / ".runtime"
LEGACY_RUNTIME = PROJECT.parent.parent / "work"
LOGS = BACKEND / "data" / "logs"
EDITOR_URL = "http://127.0.0.1:5173"
WORD = PROJECT / "word-addin"
WORD_URL = "https://localhost:3010"
WORD_ROUTE = "/?_host_Info=Word%24Win32%2416.0%24en-US"
PYTHON = sys.executable


class BasicJobLimits(ctypes.Structure):
    _fields_ = [
        ("process_time", ctypes.c_longlong), ("job_time", ctypes.c_longlong),
        ("flags", wintypes.DWORD), ("min_working_set", ctypes.c_size_t),
        ("max_working_set", ctypes.c_size_t), ("active_process_limit", wintypes.DWORD),
        ("affinity", ctypes.c_size_t), ("priority", wintypes.DWORD),
        ("scheduling", wintypes.DWORD),
    ]


class ExtendedJobLimits(ctypes.Structure):
    _fields_ = [
        ("basic", BasicJobLimits), ("io_counters", ctypes.c_ulonglong * 6),
        ("memory_limits", ctypes.c_size_t * 4),
    ]


class WindowsJob:
    """Windows closes this handle and its processes if the console is closed."""

    def __init__(self) -> None:
        self.api = ctypes.WinDLL("kernel32", use_last_error=True)
        signatures = {
            "CreateJobObjectW": ([wintypes.LPVOID, wintypes.LPCWSTR], wintypes.HANDLE),
            "SetInformationJobObject": (
                [wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD], wintypes.BOOL,
            ),
            "OpenProcess": ([wintypes.DWORD, wintypes.BOOL, wintypes.DWORD], wintypes.HANDLE),
            "AssignProcessToJobObject": ([wintypes.HANDLE, wintypes.HANDLE], wintypes.BOOL),
            "CloseHandle": ([wintypes.HANDLE], wintypes.BOOL),
        }
        for name, (arguments, result) in signatures.items():
            function = getattr(self.api, name)
            function.argtypes = arguments
            function.restype = result

        self.handle = self.api.CreateJobObjectW(None, None)
        if not self.handle:
            raise ctypes.WinError(ctypes.get_last_error())
        limits = ExtendedJobLimits()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not self.api.SetInformationJobObject(
            self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits),
        ):
            error = ctypes.WinError(ctypes.get_last_error())
            self.close()
            raise error

    def attach(self, pid: int) -> bool:
        handle = self.api.OpenProcess(0x0101, False, pid)  # SET_QUOTA | TERMINATE
        if not handle:
            return False
        try:
            return bool(self.api.AssignProcessToJobObject(self.handle, handle))
        finally:
            self.api.CloseHandle(handle)

    def close(self) -> None:
        self.api.CloseHandle(self.handle)


@dataclass(frozen=True)
class Service:
    label: str
    key: str
    url: str
    route: str
    ready: Callable[[httpx.Response], bool]
    command: tuple[str, ...]
    cwd: Path
    required: tuple[Path, ...] = ()
    env: dict[str, str] | None = None


def first_path(*paths: Path | None) -> Path | None:
    return next((path for path in paths if path is not None and path.is_file()), None)


def java_path() -> Path | None:
    installed = shutil.which("java.exe")
    java_home = os.environ.get("JAVA_HOME")
    return first_path(
        Path(java_home) / "bin" / "java.exe" if java_home else None,
        RUNTIME / "jre17" / "bin" / "java.exe",
        next(LEGACY_RUNTIME.glob("jre17/*/bin/java.exe"), None),
        LEGACY_RUNTIME / "jre17" / "bin" / "java.exe",
        Path(installed) if installed else None,
    )


def ollama_service(settings: Settings, require_model: bool = True) -> Service:
    installed = shutil.which("ollama.exe")
    user_install = os.environ.get("LOCALAPPDATA")
    portable = first_path(RUNTIME / "ollama" / "ollama.exe", LEGACY_RUNTIME / "ollama-portable" / "ollama.exe")
    binary = portable or first_path(
        Path(installed) if installed else None,
        Path(user_install) / "Programs" / "Ollama" / "ollama.exe" if user_install else None,
    ) or RUNTIME / "ollama" / "ollama.exe"
    host = urlsplit(str(settings.ollama_url)).netloc
    model = settings.ollama_model if ":" in settings.ollama_model else settings.ollama_model + ":latest"
    env = {
        "OLLAMA_HOST": host, "OLLAMA_NO_CLOUD": "1", "OLLAMA_NUM_PARALLEL": "1",
        "OLLAMA_MAX_LOADED_MODELS": "1",
        "OLLAMA_FLASH_ATTENTION": os.getenv("OLLAMA_FLASH_ATTENTION", "1"),
        "OLLAMA_KV_CACHE_TYPE": os.getenv("OLLAMA_KV_CACHE_TYPE", "q8_0"),
    }
    if portable and portable.is_relative_to(LEGACY_RUNTIME):
        env.update(USERPROFILE=str(LEGACY_RUNTIME / "ollama-profile"),
                   OLLAMA_MODELS=str(LEGACY_RUNTIME / "ollama-models"))
    if portable and portable.is_relative_to(RUNTIME):
        env["OLLAMA_MODELS"] = str(RUNTIME / "ollama-models")
    return Service(
        "Ollama", "ollama", str(settings.ollama_url), "/api/tags",
        lambda response: isinstance(models := response.json().get("models"), list) and (
            not require_model or any(item.get("name") == model for item in models)
        ),
        (str(binary), "serve"), PROJECT, (binary,), env,
    )


def services(settings: Settings) -> list[Service]:
    result: list[Service] = []
    if settings.languagetool_enabled:
        tool = RUNTIME / "LanguageTool-6.6"
        if not (tool / "languagetool-server.jar").is_file():
            legacy = LEGACY_RUNTIME / "LanguageTool-6.6"
            if (legacy / "languagetool-server.jar").is_file():
                tool = legacy
        executable = java_path() or RUNTIME / "jre17" / "bin" / "java.exe"
        result.append(Service(
            "LanguageTool", "languagetool", str(settings.languagetool_url), "/v2/languages",
            lambda response: any(item.get("longCode") == "en-US" for item in response.json()),
            (str(executable), "-cp", "languagetool-server.jar", "org.languagetool.server.HTTPServer",
             "--port", str(settings.languagetool_url.port)),
            tool, (executable, tool / "languagetool-server.jar"),
        ))
    if settings.rewrite_enabled:
        result.append(ollama_service(settings))
    dist = PROJECT / "web" / "dist"
    result.extend([
        Service(
            "Avid backend", "backend", f"http://127.0.0.1:{settings.api_port}", "/health",
            lambda response: response.json().get("status") == "ok",
            (PYTHON, "-B", "-u", "-m", "app.main"), BACKEND,
        ),
        Service(
            "Writing Desk", "web", EDITOR_URL, "/",
            lambda response: "Avid" in response.text and '<div id="root">' in response.text,
            (PYTHON, "-B", "-u", "-m", "http.server", "5173", "--bind", "127.0.0.1",
             "--directory", str(dist)),
            PROJECT, (dist / "index.html",),
        ),
    ])
    return result


def word_service(settings: Settings) -> Service:
    installed = shutil.which("node.exe")
    local = WORD / ".runtime" / "node.exe"
    node = first_path(local, Path(installed) if installed else None) or local
    return Service(
        "Word pane", "word", WORD_URL, WORD_ROUTE,
        lambda response: '<title>Avid for Word</title>' in response.text
        and response.headers.get("X-Avid-Word-Api-Port") == str(settings.api_port),
        (str(node), "server.mjs"), WORD, (node, WORD / "node_modules/office-addin-dev-certs/package.json"),
        {"AVID_API_PORT": str(settings.api_port)},
    )


def is_ready(client: httpx.Client, service: Service) -> bool:
    try:
        response = client.get(service.url.rstrip("/") + service.route, timeout=1.0)
        return response.is_success and service.ready(response)
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        return False


def port_in_use(url: str) -> bool:
    address = urlsplit(url)
    assert address.hostname
    port = address.port or (443 if address.scheme == "https" else 80)
    try:
        with socket.create_connection((address.hostname, port), timeout=0.4):
            return True
    except OSError:
        return False


def start(
    service: Service, client: httpx.Client, job: WindowsJob | None,
    owned: list[tuple[Service, subprocess.Popen[bytes], bool]],
) -> None:
    if is_ready(client, service):
        print(f"{service.label} is already ready.")
        return
    if port_in_use(service.url):
        for _ in range(10):
            time.sleep(0.35)
            if is_ready(client, service):
                print(f"{service.label} is already ready.")
                return
        if service.key == "word":
            raise RuntimeError(word_issue(client, service))
        requirement = " with the configured Qwen model" if service.key == "ollama" else ""
        raise RuntimeError(
            f"{service.url} is in use by a service other than a ready {service.label}{requirement}. "
            "Close the conflicting service and try again."
        )
    missing = [str(path) for path in service.required if not path.exists()]
    if missing:
        raise RuntimeError(f"{service.label} requires {', '.join(missing)}. Run scripts/setup_windows.ps1.")
    print(f"Starting {service.label}...")
    log = LOGS / f"{service.key}.log"
    with log.open("wb") as output:
        process = subprocess.Popen(
            service.command, cwd=service.cwd, env=os.environ | (service.env or {}),
            stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    managed = job is not None and job.attach(process.pid)
    owned.append((service, process, managed))
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"{service.label} exited with code {process.returncode}. See {log}.")
        if is_ready(client, service):
            print(f"{service.label} is ready.")
            return
        time.sleep(0.35)
    raise RuntimeError(f"{service.label} did not become ready. See {log}.")


def word_issue(client: httpx.Client, service: Service) -> str:
    try:
        response = client.get(service.url + service.route, timeout=2)
    except httpx.ConnectError as error:
        if "CERTIFICATE_VERIFY_FAILED" in str(error):
            return "Windows did not accept the Office localhost certificate. Reopen Word mode and approve the certificate prompt if shown."
        return "Word could not connect to its local HTTPS pane on port 3010."
    except httpx.HTTPError:
        return "The Word pane did not respond on port 3010."
    if response.is_success and (api_port := response.headers.get("X-Avid-Word-Api-Port")):
        return f"The running Word pane uses Avid API port {api_port}. Stop that Avid session before opening Word with the current settings."
    if response.status_code == 404 or (response.is_success and "Avid for Word" in response.text):
        return "An older Word pane server is running on port 3010. Close its node server.mjs window, then choose W again."
    return f"Port 3010 returned HTTP {response.status_code} without the expected Avid pane. Close the conflicting service."


def word_action(action: str) -> None:
    shell = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    env = {key: value for key, value in os.environ.items() if not key.casefold().startswith("npm_")}
    result = subprocess.run(
        [str(shell), "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(WORD / "launch.ps1"), action],
        cwd=WORD, env=env, check=False,
    )
    if result.returncode:
        raise RuntimeError(f"The Word add-in could not {action}. See the message above.")


def open_word(
    settings: Settings, client: httpx.Client, job: WindowsJob | None,
    owned: list[tuple[Service, subprocess.Popen[bytes], bool]],
) -> None:
    service = word_service(settings)
    try:
        if not is_ready(client, service):
            word_action("prepare")
        # The certificate can be approved during preparation. Reload the Windows trust store.
        with httpx.Client(trust_env=False, follow_redirects=False, verify=ssl.create_default_context()) as word_client:
            start(service, word_client, job, owned)
            health = word_client.get(WORD_URL + "/api/health", timeout=4)
            if not health.is_success or health.json().get("status") != "ok":
                raise RuntimeError("The Word pane is reachable but the Avid backend did not pass its health check.")
        word_action("open")
        print("Word pane is ready. Open Home > Avid in the Word document.")
    except (httpx.HTTPError, OSError, RuntimeError, ValueError) as error:
        print(f"\nWord could not open. {error}\nYou can keep using the Writing Desk.")


def pull_model(settings: Settings, client: httpx.Client, job: WindowsJob | None,
               owned: list[tuple[Service, subprocess.Popen[bytes], bool]]) -> None:
    model_service = ollama_service(settings)
    if is_ready(client, model_service):
        print(f"Ollama already has {settings.ollama_model}.")
        return
    service = ollama_service(settings, require_model=False)
    if not Path(service.command[0]).is_file():
        raise RuntimeError("Install Ollama before downloading its model. See README.md.")
    start(service, client, job, owned)
    if is_ready(client, model_service):
        print(f"Ollama already has {settings.ollama_model}.")
        return
    subprocess.run(
        [service.command[0], "pull", settings.ollama_model], cwd=PROJECT,
        env=os.environ | (service.env or {}), check=True,
    )
    if not is_ready(client, model_service):
        raise RuntimeError(f"Ollama does not list {settings.ollama_model} after download.")


def report_status(settings: Settings, client: httpx.Client) -> None:
    for service in [*services(settings), word_service(settings)]:
        if is_ready(client, service):
            message = "Ready"
        elif port_in_use(service.url):
            message = word_issue(client, service) if service.key == "word" else "Port occupied by a service that did not pass the readiness check."
        elif missing := [path for path in service.required if not path.exists()]:
            message = f"Setup needed ({missing[0]})"
        else:
            message = "Stopped"
        print(f"{service.label}: {message}")
    if not settings.rewrite_enabled:
        print("Ollama: Rewrites disabled in backend/.env")
    print(f"Logs: {LOGS}")


def stop(
    job: WindowsJob | None, owned: list[tuple[Service, subprocess.Popen[bytes], bool]],
) -> None:
    for _, process, managed in reversed(owned):
        if not managed and process.poll() is None:
            subprocess.run(
                ["taskkill.exe", "/PID", str(process.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW, check=False,
            )
    if job is not None:
        job.close()
    for _, process, _ in owned:
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


def wait_for_stop(
    owned: list[tuple[Service, subprocess.Popen[bytes], bool]],
    open_in_word: Callable[[], None], status: Callable[[], None],
) -> None:
    commands: Queue[str] = Queue()
    read_next = threading.Event()

    def read_commands() -> None:
        while True:
            read_next.wait()
            read_next.clear()
            try:
                commands.put(input("\nEnter to stop, W for Word, S for status: ").strip().casefold())
            except EOFError:
                commands.put("")
                return

    threading.Thread(target=read_commands, daemon=True).start()
    read_next.set()
    while True:
        try:
            command = commands.get(timeout=0.5)
        except Empty:
            for item in owned[:]:
                service, process, _ = item
                if process.poll() is None:
                    continue
                if service.key in {"word", "ollama"}:
                    print(f"\n{service.label} stopped. See {LOGS / (service.key + '.log')}.")
                    owned.remove(item)
                else:
                    raise RuntimeError(f"{service.label} stopped. See {LOGS / (service.key + '.log')}.")
            continue
        if not command:
            return
        if command == "w":
            open_in_word()
        elif command == "s":
            status()
        else:
            print("Use W to open Word, S for status, or Enter to stop.")
        read_next.set()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-browser", action="store_true", help="Start the services without opening a browser.")
    parser.add_argument("--word", action="store_true", help="Open the Word add-in with Avid.")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--status", action="store_true", help="Check local services without starting them.")
    modes.add_argument("--pull-model", action="store_true", help="Download the configured model for local Ollama.")
    args = parser.parse_args()
    os.chdir(BACKEND)
    print("Avid Writing Desk")
    job = None
    owned: list[tuple[Service, subprocess.Popen[bytes], bool]] = []
    try:
        settings = Settings()
        with httpx.Client(trust_env=False, follow_redirects=False, verify=ssl.create_default_context()) as client:
            if args.status:
                report_status(settings, client)
                return 0
            LOGS.mkdir(parents=True, exist_ok=True)
            try:
                job = WindowsJob()
            except OSError:
                print("Use Enter or Ctrl+C to stop the services cleanly.")
            if args.pull_model:
                pull_model(settings, client, job, owned)
                return 0
            for service in services(settings):
                if service.key == "ollama":
                    try:
                        start(ollama_service(settings, require_model=False), client, job, owned)
                        if not is_ready(client, service):
                            print(f"Rewrites need {settings.ollama_model}. Run Setup Avid.cmd -Rewrites.")
                    except (OSError, RuntimeError) as error:
                        print(f"Rewrites are unavailable. {error}\nContinuing with local proofreading.")
                    continue
                start(service, client, job, owned)
            print(f"\nAvid is ready at {EDITOR_URL}")
            if not args.no_browser:
                webbrowser.open(EDITOR_URL)
            if args.word:
                open_word(settings, client, job, owned)
            if owned:
                wait_for_stop(owned, lambda: open_word(settings, client, job, owned),
                              lambda: report_status(settings, client))
    except KeyboardInterrupt:
        print()
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f"\nAvid could not start or stay running. {error}")
        return 1
    finally:
        stop(job, owned)
        if owned:
            print("Avid services stopped.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

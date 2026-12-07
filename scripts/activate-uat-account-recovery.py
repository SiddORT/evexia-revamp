#!/usr/bin/env python3
"""Historical procedure for a now-retired, incident-pinned UAT runtime.

The original container was subsequently deleted by an unestablished action.
Do not retarget this procedure or activate its stale image/prepared containers
against the replacement service. Its original target pin must remain intact.

Uses the existing local Docker daemon, not deployment/Compose/startup wrappers.
No API probes, suites, migrations, package synchronization or record changes.
Clones private runtime configuration in memory; never prints or saves it.
Never removes a container. Original and workers-off fallback remain available.
"""
import copy
import fcntl
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
import tarfile
import time
from urllib.parse import quote

OLD = "9261d1b738cae3bfe44703c8d7e7430909251b3c4b83396a4b4059b9296dbec1"
BASE = "sha256:417d99db28e0c66716bd633723dbf407698b02d7c97474845a3da27490f90d97"
CANDIDATE = "sha256:d30fa276061906bf5a5680c70e9a726e81f3bb7dd2fd90ae0bedf113839a8222"
NETWORK = "newuatallergyevexiain_default"
STARTED = "2026-12-07T08:22:01.820230783Z"
NAME = "evexia-backend"
BACKUP = "evexia-backend-before-account-recovery-9261d1b738ca"
READY = "evexia-backend-account-ready-9261d1b738ca"
FALLBACK = "evexia-backend-account-rollback-9261d1b738ca"
FAILED = "evexia-backend-account-failed-9261d1b738ca"
COMMAND = [
    "/workspace/.venv/bin/python", "-B", "-m", "uvicorn", "app.main:app",
    "--no-proxy-headers", "--host", "0.0.0.0", "--port", "8080", "--lifespan", "off",
]


class LocalDocker(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(60)
        self.sock.connect("/var/run/docker.sock")


def require(condition):
    if not condition:
        raise RuntimeError()


def command(args, input_text=None):
    result = subprocess.run(args, input=input_text, capture_output=True, text=True, timeout=30)
    require(result.returncode == 0)
    return result.stdout


def empty_added_directory(path):
    """Added empty directory trees are not persisted file content."""
    result = command([
        "docker", "exec", "-i", OLD, "/workspace/.venv/bin/python", "-B", "-c",
        """
import json, os, stat, sys, time
def fail(error=None):
    raise RuntimeError()
try:
    path = sys.stdin.read()
    if not os.path.isabs(path) or path == '/' or not stat.S_ISDIR(os.lstat(path).st_mode):
        fail()
    deadline, count = time.monotonic() + 5, 0
    for directory, names, files in os.walk(path, followlinks=False, onerror=fail):
        count += 1 + len(names)
        if files or count > 5000 or time.monotonic() > deadline:
            fail()
        for name in names:
            if not stat.S_ISDIR(os.lstat(os.path.join(directory, name)).st_mode):
                fail()
    print(json.dumps(True))
except Exception:
    print(json.dumps(False))
""",
    ], input_text=path)
    return json.loads(result) is True


def host_config_matches(expected, actual):
    normalized = copy.deepcopy(expected)
    # Docker can materialize an unspecified optional boolean as its false
    # default. Never equate null with true or normalize any other field.
    if normalized.get("OomKillDisable") is None and actual.get("OomKillDisable") is False:
        normalized["OomKillDisable"] = False
    return normalized == actual


def main():
    require(sys.argv[1:] == ["--approve-temporary-workers-off"])
    root = Path("/var/www/admin-uat.allergyevexia.in")
    require(Path.cwd().resolve() == root or root in Path.cwd().resolve().parents)
    lock = os.open(root / ".deploy.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    require(stat.S_ISREG(os.fstat(lock).st_mode))
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    stage = "local_daemon"
    prefix = ""
    changed = False
    replacement = None
    fallback = None
    storage_verified_after_stop = True

    def api(method, path, payload=None, missing=False):
        connection = LocalDocker("localhost")
        try:
            body = None if payload is None else json.dumps(payload).encode("utf-8")
            connection.request(method, prefix + path, body=body,
                               headers={"Content-Type": "application/json"})
            response = connection.getresponse()
            raw = response.read()
            if missing and response.status == 404:
                return None
            require(200 <= response.status < 300)
            return json.loads(raw) if raw else None
        finally:
            connection.close()

    try:
        endpoint = os.environ.get("DOCKER_HOST")
        if not endpoint:
            context = json.loads(command([
                "docker", "context", "inspect", "--format", "{{json .Endpoints.docker.Host}}",
            ]))
            endpoint = context
        require(endpoint == "unix:///var/run/docker.sock")
        version = api("GET", "/version")["ApiVersion"]
        require(re.fullmatch(r"\d+\.\d+", version) is not None)
        prefix = "/v" + version
        stage = "pinned_runtime"
        original = api("GET", "/containers/" + OLD + "/json")
        require(original["Id"] == OLD and original["Name"] == "/" + NAME)
        require(original["Image"] == BASE and original["State"]["Running"])
        require(original["State"]["StartedAt"] == STARTED)
        config, host = original["Config"], original["HostConfig"]
        require(config["WorkingDir"] == "/app" and not config.get("Entrypoint"))
        require(not original.get("Mounts") and not config.get("Volumes"))
        require(not config.get("Healthcheck") and not host.get("AutoRemove"))
        require(set(original["NetworkSettings"]["Networks"]) == {NETWORK})
        require(host["PortBindings"] == {
            "8080/tcp": [{"HostIp": "127.0.0.1", "HostPort": "8080"}],
        })
        project = (config.get("Labels") or {}).get("com.docker.compose.project")
        require(isinstance(project, str) and bool(project))

        stage = "unmounted_storage"
        environment = {}
        for item in config.get("Env") or []:
            key, value = item.split("=", 1)
            require(key.lower() not in environment)
            environment[key.lower()] = value
        local_root = (environment.get("local_storage_root")
                      if environment.get("storage_backend", "local") != "s3" else None)

        def empty_storage():
            if not local_root:
                return set()
            # Metadata only, captured privately. Do not import/start the API.
            observation = command([
                "docker", "exec", "-i", OLD, "/workspace/.venv/bin/python", "-B", "-c",
                """
import json, os, stat, sys, time
from pathlib import Path
from app.core.config import get_settings
def ensure(value):
    if not value:
        raise ValueError()
try:
    root = sys.stdin.read()
    ensure(root == get_settings().local_storage_root)
    ensure(os.path.isabs(root) and os.path.normpath(root) == root and root != '/')
    ensure(str(Path(root).resolve()) == root)
    pending, directories, count = [root], [], 0
    deadline = time.monotonic() + 5
    while pending:
        ensure(count <= 5000 and time.monotonic() <= deadline)
        directory = pending.pop()
        info = os.lstat(directory)
        ensure(stat.S_ISDIR(info.st_mode) and not stat.S_ISLNK(info.st_mode))
        directories.append(directory)
        with os.scandir(directory) as entries:
            for entry in entries:
                count += 1
                ensure(count <= 5000 and time.monotonic() <= deadline)
                info = entry.stat(follow_symlinks=False)
                ensure(stat.S_ISDIR(info.st_mode) and not stat.S_ISLNK(info.st_mode))
                pending.append(entry.path)
    print(json.dumps({'empty': True, 'directories': directories}))
except Exception:
    print(json.dumps({'empty': False}))
""",
            ], input_text=local_root)
            result = json.loads(observation)
            require(result.get("empty") is True)
            return set(result["directories"])

        stage = "empty_local_storage"
        storage_directories = empty_storage()
        storage_parents = {str(parent) for parent in Path(local_root).parents} if local_root else set()
        stage = "runtime_filesystem"
        for line in command(["docker", "diff", OLD]).splitlines():
            kind, separator, path = line.partition(" ")
            require(bool(separator))
            harmless = (
                path == "/tmp" or path.startswith("/tmp/")
                or path == "/root/.cache/uv" or path.startswith("/root/.cache/uv/")
                or (kind == "C" and path in ("/root", "/root/.cache"))
                or (kind in ("A", "C") and path in storage_directories)
                or (kind == "C" and path in storage_parents)
                or (kind == "A" and empty_added_directory(path))
            )
            require(harmless)

        stage = "network_identity"
        network = api("GET", "/networks/" + NETWORK)
        require(network["Driver"] == "bridge")
        require((network.get("Labels") or {}).get("com.docker.compose.project") == project)
        require(host["NetworkMode"] in (NETWORK, network["Id"]))
        endpoint = original["NetworkSettings"]["Networks"][NETWORK]
        address = ipaddress.ip_address(endpoint["IPAddress"])
        require(address.version == 4 and not endpoint.get("GlobalIPv6Address"))
        require(any(
            address in ipaddress.ip_network(item["Subnet"])
            for item in network["IPAM"]["Config"] if item.get("Subnet") and ":" not in item["Subnet"]
        ))
        stage = "candidate_identity"
        base = api("GET", "/images/" + BASE + "/json")
        image = api("GET", "/images/" + CANDIDATE + "/json")
        require(image["Id"] == CANDIDATE and base["Id"] == BASE)
        require(not image["Config"].get("Healthcheck") and not image["Config"].get("Volumes"))
        require(image["RootFS"]["Layers"][:len(base["RootFS"]["Layers"])] == base["RootFS"]["Layers"])
        require(len(image["RootFS"]["Layers"]) == len(base["RootFS"]["Layers"]) + 2)
        for name in (BACKUP, FAILED):
            require(api("GET", "/containers/" + name + "/json", missing=True) is None)

        def clone(image_id):
            payload = copy.deepcopy(config)
            payload["Image"] = image_id
            payload["Cmd"] = COMMAND
            payload["Entrypoint"] = None
            # Do not falsely claim the old Compose hash still describes the
            # deliberately different image/command. Retain project/service IDs.
            labels = payload.setdefault("Labels", {})
            labels.pop("com.docker.compose.config-hash", None)
            payload["HostConfig"] = copy.deepcopy(host)
            settings = {"Aliases": endpoint.get("Aliases") or [],
                        "IPAMConfig": {"IPv4Address": str(address)}}
            if endpoint.get("MacAddress"):
                settings["MacAddress"] = endpoint["MacAddress"]
            if endpoint.get("DriverOpts"):
                settings["DriverOpts"] = endpoint["DriverOpts"]
            payload["NetworkingConfig"] = {"EndpointsConfig": {NETWORK: settings}}
            return payload

        # Resume only the exact containers already created for this incident.
        fallback = "3b6312a92f5f9133909d701d9a402d0a17241e8cc1e1968eb4f54edb4a884069"
        replacement = "8ce6b429e71ff9ea5a2c06f923cd8ab17690e448f417d2a48d4365629adce611"
        stage = "resolved_configuration"
        for identifier, image_id in ((fallback, BASE), (replacement, CANDIDATE)):
            prepared = api("GET", "/containers/" + identifier + "/json")
            expected_name = FALLBACK if identifier == fallback else READY
            require(prepared["Id"] == identifier and prepared["Name"] == "/" + expected_name)
            require(prepared["Image"] == image_id)
            require(prepared["State"].get("StartedAt") in (None, "", "0001-01-01T00:00:00Z"))
            expected_config = clone(image_id)
            expected_config.pop("HostConfig")
            expected_config.pop("NetworkingConfig")
            require(prepared["Config"] == expected_config)
            require(host_config_matches(host, prepared["HostConfig"]))
            require(not prepared["State"]["Running"] and not prepared.get("Mounts"))
            require(set(prepared["NetworkSettings"]["Networks"]) == {NETWORK})
            require(prepared["NetworkSettings"]["Networks"][NETWORK]["IPAMConfig"]["IPv4Address"] == str(address))
        stage = "final_runtime_guard"
        empty_storage()
        current = api("GET", "/containers/" + OLD + "/json")
        # Our bounded metadata interpreter may transiently add an ExecID.
        require({key: value for key, value in current.items() if key != "ExecIDs"}
                == {key: value for key, value in original.items() if key != "ExecIDs"})
        stage = "stop_original"
        storage_verified_after_stop = not bool(local_root)
        changed = True
        api("POST", "/containers/" + OLD + "/stop?t=20")
        if local_root:
            stage = "post_stop_empty_storage"
            connection = LocalDocker("localhost")
            try:
                connection.request("GET", prefix + "/containers/" + OLD
                                   + "/archive?path=" + quote(local_root + "/.", safe=""))
                response = connection.getresponse()
                require(response.status == 200)
                deadline = time.monotonic() + 5
                # Inspect directory headers only, without extracting anything.
                # Reject the first file/link before iterating over its payload.
                with tarfile.open(fileobj=response, mode="r|") as archive:
                    for count, member in enumerate(archive, 1):
                        require(count <= 5000 and time.monotonic() <= deadline and member.isdir())
            finally:
                connection.close()
            storage_verified_after_stop = True
        stage = "retain_original"
        api("POST", "/containers/" + OLD + "/rename?name=" + BACKUP)
        stage = "activate_workers_off_candidate"
        api("POST", "/containers/" + replacement + "/rename?name=" + NAME)
        api("POST", "/containers/" + replacement + "/start")
        print("RECOVERY_START_REQUEST_ACCEPTED: application verification still required")
        print("ACTIVE_CONTAINER=" + replacement)
        print("ACTIVE_IMAGE=" + CANDIDATE)
        print("WORKERS_OFF_ROLLBACK_CONTAINER=" + fallback)
        print("ORIGINAL_STOPPED_CONTAINER=" + OLD)
        print("BACKGROUND_WORKERS=OFF")
        print("NEXT=manually retry Admin; do not start the original backup or run deployment wrappers")
    except BaseException:
        print("RECOVERY_BLOCKED_STAGE=" + stage)
        if not changed:
            print("ORIGINAL_RUNTIME_NOT_CHANGED")
        else:
            try:
                current = api("GET", "/containers/" + OLD + "/json")
                if current["State"]["Running"] and current["Name"] == "/" + NAME:
                    print("ORIGINAL_RUNTIME_STILL_RUNNING")
                elif not storage_verified_after_stop:
                    print("ORIGINAL_RETAINED_STOPPED: storage changed or could not be confirmed empty; preservation requires operator attention")
                else:
                    candidate = api("GET", "/containers/" + replacement + "/json")
                    if (candidate["State"]["Running"]
                            or candidate["State"].get("StartedAt") not in
                            (None, "", "0001-01-01T00:00:00Z")):
                        print("CANDIDATE_MAY_HAVE_SERVED_REQUESTS: preserve its local files before any rollback")
                        raise RuntimeError()
                    if candidate["Name"] == "/" + NAME:
                        api("POST", "/containers/" + replacement + "/rename?name=" + FAILED)
                    if current["Name"] == "/" + NAME:
                        api("POST", "/containers/" + OLD + "/rename?name=" + BACKUP)
                    api("POST", "/containers/" + fallback + "/rename?name=" + NAME)
                    api("POST", "/containers/" + fallback + "/start")
                    print("ROLLBACK_START_REQUEST_ACCEPTED: original image, background workers OFF; original 503 may remain")
                    print("ROLLBACK_CONTAINER=" + fallback)
            except BaseException:
                print("ROLLBACK_NEEDS_OPERATOR_ATTENTION: no containers were deleted; do not start the original backup")
        if replacement:
            print("PREPARED_CANDIDATE_CONTAINER=" + replacement)
        if fallback:
            print("PREPARED_WORKERS_OFF_ROLLBACK_CONTAINER=" + fallback)
        raise SystemExit(1) from None
    finally:
        os.close(lock)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("RECOVERY_BLOCKED: could not establish the approved local operator context")
        raise SystemExit(1) from None

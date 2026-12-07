"""
Getplay GPU on demand, on Modal (https://modal.com, a free monthly credit covers light use).

The main worker calls the "start" link below when uploads pile up (apps/api/src/media/gpu-burst.ts). This starts
one NVIDIA T4 that runs the normal media worker with VIDEO_ENCODER=nvenc. It takes videos from the same queue as
the main server and stops by itself once the queue has been empty for 5 minutes, so you pay only while it encodes.

PostgreSQL and Redis stay private: the GPU reaches them through an SSH tunnel to your main server, with a key that
can only forward those two ports. Step by step: DEPLOYMENT.md, "GPU on demand (Modal)".

Deploy from the repository root:   modal deploy deploy/modal/getplay_gpu.py
"""
import base64
import hmac
import os
import pathlib
import socket
import subprocess
import time
from urllib.parse import urlsplit, urlunsplit

import modal

REPO = pathlib.Path(__file__).resolve().parents[2]
SECRET = modal.Secret.from_name("getplay-gpu")  # your server's freeme.env plus GPU_START_TOKEN, GPU_SSH_TARGET, GPU_SSH_KEY_B64
GPU = os.environ.get("GETPLAY_GPU", "T4")  # T4 or L4: both have the NVENC video encoder (A100 and H100 do not)

app = modal.App("getplay-gpu")

gpu_image = (
    modal.Image.from_registry("ubuntu:24.04", add_python="3.12")
    # "video" lets ffmpeg reach the GPU's encoder chip, not only its compute cores.
    .env({"DEBIAN_FRONTEND": "noninteractive", "NVIDIA_DRIVER_CAPABILITIES": "compute,utility,video"})
    .apt_install("ffmpeg", "openssh-client", "curl", "ca-certificates", "gnupg")
    .run_commands("curl -fsSL https://deb.nodesource.com/setup_22.x | bash -", "apt-get install -y nodejs")
    .add_local_dir(REPO, "/app", copy=True, ignore=["**/node_modules", "**/.git", "**/.next", "**/dist", "**/.env", "**/.env.*", "**/*.log", "**/.data"])
    .run_commands("cd /app && npm ci --workspace @getplay/api --workspace @getplay/shared --include-workspace-root && npm run build -w @getplay/api")
)
web_image = modal.Image.debian_slim().pip_install("fastapi[standard]")


def _wait_port(port: int, seconds: int = 30) -> bool:
    end = time.time() + seconds
    while time.time() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=2):
                return True
        except OSError:
            time.sleep(1)
    return False


def _tunnel(env: dict) -> list[str]:
    """Opens the SSH tunnel and points DATABASE_URL and REDIS_URL at it. Returns problems found (empty = fine)."""
    target, key = env.get("GPU_SSH_TARGET", "").strip(), env.get("GPU_SSH_KEY_B64", "").strip()
    if not target or not key:
        return ["GPU_SSH_TARGET and GPU_SSH_KEY_B64 are missing from the Modal secret, so the GPU cannot reach your database."]
    ssh_dir = pathlib.Path("/root/.ssh")
    ssh_dir.mkdir(mode=0o700, exist_ok=True)
    key_file = ssh_dir / "getplay_gpu"
    key_file.write_bytes(base64.b64decode(key))
    key_file.chmod(0o600)
    forwards, problems = [], []
    for i, name in enumerate(["DATABASE_URL", "REDIS_URL"]):
        url = urlsplit(env.get(name, ""))
        if not url.hostname:
            problems.append(f"{name} is missing from the Modal secret.")
            continue
        local = 15432 + i * 1000  # 15432 for PostgreSQL, 16432 for Redis
        forwards += ["-L", f"{local}:{url.hostname}:{url.port or (5432 if i == 0 else 6379)}"]
        auth = url.netloc.rsplit("@", 1)[0] + "@" if "@" in url.netloc else ""
        env[name] = urlunsplit((url.scheme, f"{auth}127.0.0.1:{local}", url.path, url.query, url.fragment))
    if problems:
        return problems
    subprocess.Popen(["ssh", "-N", "-i", str(key_file), "-o", "StrictHostKeyChecking=accept-new", "-o", "ExitOnForwardFailure=yes",
                      "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4", *forwards, target])
    for port, what in [(15432, "PostgreSQL"), (16432, "Redis")]:
        if not _wait_port(port):
            problems.append(f"The SSH tunnel to {target} did not open a path to {what}. Check GPU_SSH_TARGET, the key and the permitopen line on the server.")
    return problems


@app.function(image=gpu_image, gpu=GPU, secrets=[SECRET], timeout=4 * 3600, max_containers=1)
def encode():
    """One GPU worker: takes videos until the queue has been empty for WORKER_EXIT_WHEN_IDLE_SECONDS, then stops."""
    env = dict(os.environ)
    problems = _tunnel(env)
    if problems:
        raise RuntimeError(" ".join(problems))
    env.update({"VIDEO_ENCODER": "nvenc", "WORKER_EXIT_WHEN_IDLE_SECONDS": env.get("WORKER_EXIT_WHEN_IDLE_SECONDS", "300"),
                "WORKER_METRICS_PORT": "", "LIVE_RTMP_HLS_DIR": "", "SCRATCH_DIR": "/tmp/getplay"})
    subprocess.run(["node", "dist/worker.js"], cwd="/app/apps/api", env=env, check=True)


@app.function(image=gpu_image, gpu=GPU, secrets=[SECRET], timeout=300)
def check() -> dict:
    """The Test button in Administration → Secrets: is there a GPU, does its video encoder work, is the database reachable?"""
    gpu = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip() or "none"
    enc = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=size=256x256:rate=1", "-frames:v", "1",
                          "-vf", "format=nv12", "-c:v", "h264_nvenc", "-f", "null", "-"], capture_output=True, text=True)
    if enc.returncode != 0:
        return {"ok": False, "gpu": gpu, "encoder": "failed", "message": f"The GPU's video encoder did not work: {enc.stderr.strip()[-300:]}"}
    problems = _tunnel(dict(os.environ))
    if problems:
        return {"ok": False, "gpu": gpu, "encoder": "h264_nvenc", "message": " ".join(problems)}
    return {"ok": True, "gpu": gpu, "encoder": "h264_nvenc", "message": "Ready: the GPU encodes and reaches your database and Redis."}


@app.function(image=web_image, secrets=[SECRET])
@modal.fastapi_endpoint(method="POST")
async def start(request: "fastapi.Request"):  # noqa: F821 (fastapi exists only in web_image)
    """The GPU start link (GPU_START_URL). Body: {"token": GPU_START_TOKEN, "action": "start" | "check"}."""
    from fastapi.responses import JSONResponse

    try:
        body = await request.json()
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}

    expected = os.environ.get("GPU_START_TOKEN", "")
    if len(expected) < 16 or not hmac.compare_digest(str(body.get("token", "")).encode(), expected.encode()):
        return JSONResponse({"ok": False, "message": "Wrong GPU start password (GPU_START_TOKEN differs between Getplay and Modal)."}, status_code=401)
    if body.get("action") == "check":
        return await check.remote.aio()
    await encode.spawn.aio()
    return {"ok": True, "message": "GPU worker starting."}

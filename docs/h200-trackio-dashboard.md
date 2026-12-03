# Private Trackio dashboard (SSH / LAN)

Training logs numeric metrics once per optimizer step to the local project automotive-agent-llm (TRACKIO_DIR=/runs/trackio inside the training container, HOST_RUNS/trackio on VAST). The checkpoint comparator logs aggregate automotive dev metrics, and IFEval comparison can log its aggregate metrics. Trackio is independent of SLURM and the public GitHub Pages research overview; do not publish private metrics, run paths or access URLs there.

First [source the private H200 environment file](h200-environment.md) in this SSH session to load HOST_RUNS, TRAIN_IMAGE and the expected image checksum. Use the same run directory as training.

## Start on a permitted CPU host

Use a site-approved dashboard host with access to the same private shared run directory. Only use a login node if long-running CPU/web services are permitted. Start in a foreground SSH terminal or an approved tmux session; Ctrl-C stops the dashboard, not training. No GPU allocation is required.

```bash
# Set HOST_RUNS to the same shared run root used by submit-h200.sh.
: "${HOST_RUNS:?}"
mkdir -p "$HOST_RUNS/trackio"
bash scripts/slurm/start-dashboard.sh --local
```

Local mode needs a Python environment with the same validated Trackio version as training (DASHBOARD_PYTHON selects it). To avoid installing packages on the host, reuse the same approved training image and digest:

```bash
: "${TRAIN_IMAGE:?}" "${TRAIN_IMAGE_SHA256:?}"
bash scripts/slurm/start-dashboard.sh --enroot
```

Enroot mode creates a separate CPU container, mounts only scripts and Trackio data, hides GPU devices, verifies the image SHA-256 and cleans up on exit. It does not require Pyxis, a training job, HF model cache or SLURM GPU allocation. Enroot networking/mount hooks and CPU-only access must be verified at the site. Do not bypass scheduler or login-node service rules. A node failure or SIGKILL may leave a container requiring manual cleanup.

The Python entrypoint explicitly sets host, server_port, share=False, open_browser=False, block_thread=True and mcp_server=False. It rejects inherited TRACKIO_* settings other than TRACKIO_DIR and fails if the installed Trackio version lacks required launch options. No public Gradio share or HF sync. The directory must be private and writable because Trackio may update local storage. Check same-version access, live refresh and actual SQLite/storage locking on VAST in the first synthetic training smoke; do not assume multi-node concurrent writers are safe.

## Recommended: SSH tunnel

Default bind is 127.0.0.1:7860 on the dashboard host. On your workstation (not inside the server SSH shell), open a separate SSH session:

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:7860:127.0.0.1:7860 USER@DASHBOARD_HOST
```

Open http://127.0.0.1:7860 in the workstation browser. The SSH server must permit forwarding; if a jump host is required, use the site's approved ProxyJump/SSH configuration. If local port 7860 is occupied, forward local 7861 to remote 7860 and open localhost:7861. For a server port collision, start the dashboard with --port 7861 and adjust the remote tunnel target. Verify the actual bound port printed by Trackio.

## Optional: approved direct LAN access

```bash
bash scripts/slurm/start-dashboard.sh --enroot --host 0.0.0.0 --port 7860 --allow-remote
```

Or use --local instead of --enroot. Open http://DASHBOARD_HOST_IP:7860 on the workstation. 0.0.0.0 is a bind address, not the browser destination. Non-loopback binding requires explicit --allow-remote; restrict network access using approved firewall/reverse proxy/access control. Do not expose publicly or assume Trackio write tokens protect read access. SSH access alone does not imply the HTTP port is reachable. Never share the write token or dashboard logs publicly. Use loopback + tunnel if direct access is not approved.

## Training monitoring

- Trackio: loss, gradient norm, learning rate, epoch and other finite numeric Trainer metrics; dev checkpoint comparison after training. No invented scores or remaining-time estimates.
- SLURM: squeue -j JOB_ID, sacct -j JOB_ID (if accounting enabled), tail -f "$HOST_RUNS/logs/JOBNAME-JOB_ID.out" and .err.
- Orchestration: inspect experiment.json and per-stage .log files under the individual run directory. Prepare can finish awaiting_independent_approval without starting training.
- Actual dashboard launch and simultaneous live read/write remain unverified until executed in the private environment. If locking occurs, stop concurrent writers, preserve evidence and inspect storage semantics before further sweeps. Do not change database locking settings blindly.

References: [Trackio dashboard launch](https://huggingface.co/docs/trackio/launch), [environment variables](https://huggingface.co/docs/trackio/environment_variables).

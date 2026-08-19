# Ansible deployment (http-host only)

This is an Ansible replacement for the **http-host** path of `./init-server.py`
(`ssh_lib.tasks.prepare_shared` + `prepare_http_host` + `run_http_host_sync`).

**Not covered yet:** `tile-gen`, `loadbalancer`, `roundrobin-dns-writer`. Keep using
`./init-server.py` (see repo root and `docs/self_hosting.md`) for those until this
playbook grows to cover them. `init-server.py`/`ssh_lib` are left in place and still
work exactly as before — this is an additive alternative, not a cutover.

## Setup

```
pip install ansible python-dotenv   # or: uv pip install ansible python-dotenv
cd ansible
```

All host and deployment config comes from `../config/.env` (the same file
`init-server.py` uses) via the dynamic inventory script `inventory.py` — there's no
separate inventory file to maintain and no hostname to pass on the command line.

By default the SSH target is `DOMAIN_DIRECT` (your public domain), user `root`, port
`22` — the common case where the domain you're serving tiles from is the same box you
SSH into. If that's not true for your setup, set `SSH_HOST`, `SSH_USER`, `SSH_PORT` in
`config/.env` (see `config/.env.sample`).

`SSH_PASSWD`, if set, is used for both SSH login and sudo/become, same as
`init-server.py`. Leave it empty to use your `~/.ssh/config` + key auth instead.

## Usage

```
# Full deploy: packages, kernel tuning, nginx, certbot, upload http_host module,
# then run a sync (downloads assets/tiles, mounts btrfs images, writes nginx
# config, requests/renews the Let's Encrypt cert).
ansible-playbook site.yml

# Same, but also install the every-minute autoupdate cron
# (equivalent to `./init-server.py http-host-autoupdate`)
ansible-playbook site.yml -e enable_cron=true

# Re-run just the sync step (equivalent to `./init-server.py http-host-sync`)
ansible-playbook site.yml --tags sync

# See what would change without applying it
ansible-playbook site.yml --check --diff
```

Useful tags: `shared` (user/packages/rclone/venv/config.json), `kernel`, `nginx`,
`certbot`, `upload` (ship the `http_host` module code), `cron`, `sync`.

## Verify

```
curl -sI https://YOUR_DOMAIN/monaco | sort
```

Or check the `test with:` curl lines printed at the end of the sync task's output.

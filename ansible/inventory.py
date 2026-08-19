#!/usr/bin/env python3
"""
Dynamic Ansible inventory for OpenFreeMap http-host deployment.

Reads all host and deployment configuration from config/.env (the same file
used by ./init-server.py), so there's a single source of truth instead of
passing a hostname on the command line.

Recognized keys (see config/.env.sample):
  SSH_HOST          - hostname/IP to connect to. Defaults to DOMAIN_DIRECT,
                       since for most self-hosters the SSH target and the
                       public domain are the same box.
  SSH_USER          - SSH user. Defaults to 'root'.
  SSH_PORT          - SSH port. Defaults to 22.
  SSH_PASSWD        - if set, used for both SSH login and sudo/become.
                       Leave empty to use your ~/.ssh/config + key auth
                       (recommended, and what the "map" alias in this repo's
                       docs assumes).
  DOMAIN_DIRECT, DOMAIN_ROUNDROBIN, LETSENCRYPT_EMAIL, SKIP_PLANET,
  SELF_SIGNED_CERTS, HTTP_HOST_LIST, TELEGRAM_TOKEN, TELEGRAM_CHAT_ID
                    - forwarded verbatim into config.json on the server,
                      same as ssh_lib.tasks.upload_config_json.

Supports the same ENV=<name> convention as ssh_lib: with ENV=staging set,
reads config/.env.staging instead of config/.env.

Usage: ansible-playbook -i inventory.py site.yml
"""

import json
import os
import sys
from pathlib import Path

from dotenv import dotenv_values


REPO_ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = REPO_ROOT / 'config'

env_name = os.getenv('ENV')
env_file = CONFIG_DIR / (f'.env.{env_name}' if env_name else '.env')

if not env_file.exists():
    sys.exit(f'{env_file} does not exist. Copy config/.env.sample to config/.env and fill it in.')

env = dotenv_values(env_file)


def val(key, default=''):
    return (env.get(key) or default).strip()


def bool_val(key, default=False):
    raw = val(key)
    if not raw:
        return default
    return raw.lower() == 'true'


domain_direct = val('DOMAIN_DIRECT')
ssh_host = val('SSH_HOST') or domain_direct

if not ssh_host:
    sys.exit('Set SSH_HOST or DOMAIN_DIRECT in config/.env so inventory.py knows what to connect to.')

hostvars = {
    'ansible_host': ssh_host,
    'ansible_user': val('SSH_USER', 'root'),
    'ansible_port': int(val('SSH_PORT', '22')),
    #
    'domain_direct': domain_direct,
    'domain_roundrobin': val('DOMAIN_ROUNDROBIN'),
    'letsencrypt_email': val('LETSENCRYPT_EMAIL'),
    'skip_planet': bool_val('SKIP_PLANET'),
    'self_signed_certs': bool_val('SELF_SIGNED_CERTS'),
    'http_host_list': [h.strip() for h in val('HTTP_HOST_LIST').split(',') if h.strip()],
    'telegram_token': val('TELEGRAM_TOKEN'),
    'telegram_chat_id': val('TELEGRAM_CHAT_ID'),
}

ssh_passwd = val('SSH_PASSWD')
if ssh_passwd:
    hostvars['ansible_password'] = ssh_passwd
    hostvars['ansible_become_password'] = ssh_passwd

inventory = {
    'ofm_http_host': {
        'hosts': [ssh_host],
    },
    '_meta': {
        'hostvars': {
            ssh_host: hostvars,
        }
    },
}

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--host':
        print(json.dumps(hostvars if sys.argv[2] == ssh_host else {}))
    else:
        print(json.dumps(inventory))

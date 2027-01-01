<div align="center">

<img src="docs/social-card.png" alt="Lagoon Cockpit" width="600">

# Lagoon Cockpit

**Self-hosted, mobile-first Docker management.**

Monitor, manage, and automate your infrastructure from your phone — no SSH required.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![GitHub Stars](https://img.shields.io/github/stars/Lagoon-Tech-Systems/lagoon-cockpit?style=social)](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/stargazers)
[![GitHub Issues](https://img.shields.io/github/issues/Lagoon-Tech-Systems/lagoon-cockpit)](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/issues)
[![Last Commit](https://img.shields.io/github/last-commit/Lagoon-Tech-Systems/lagoon-cockpit)](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/commits/main)
[![Docker](https://img.shields.io/badge/ghcr.io-cockpit-2496ED?logo=docker&logoColor=white)](https://github.com/orgs/lagoon-tech-systems/packages/container/cockpit)
[![npm](https://img.shields.io/npm/v/lagoon-cockpit-cli)](https://www.npmjs.com/package/lagoon-cockpit-cli)
[![React Native](https://img.shields.io/badge/React%20Native-Expo%2055-61DAFB?logo=react&logoColor=white)](https://expo.dev/)

</div>

---

## The Problem

Portainer and Rancher are powerful, but they're desktop web UIs. When your server goes down at 2 AM, you're reaching for your phone, not your laptop.

**Lagoon Cockpit** gives you a native mobile app + CLI + lightweight API agent. No Kubernetes required. Just Docker.

---

## Demo

<div align="center">
<img src="docs/demo.gif" alt="Lagoon Cockpit Demo" width="300">
</div>

---

## Screenshots

<div align="center">

| Overview Dashboard | Containers | Compose Stacks | Manage Hub |
|:--:|:--:|:--:|:--:|
| ![Overview](docs/screenshots/overview.png) | ![Containers](docs/screenshots/containers.png) | ![Stacks](docs/screenshots/stacks.png) | ![Manage](docs/screenshots/manage.png) |
| Real-time gauges, uptime, system resources | Search, filter, bulk actions with inline controls | Compose projects with stack-level health | 14+ screens: System Map, Disk, Webhooks, Alerts |

</div>

---

## How It Compares

| Feature | Lagoon Cockpit | Portainer | Rancher |
|---------|:-:|:-:|:-:|
| Native mobile app (iOS/Android) | ✅ | ❌ | ❌ |
| CLI companion | ✅ | ❌ | ✅ |
| Multi-server from one app | ✅ | ✅ (paid) | ✅ |
| Windows Server support | ✅ | ❌ | ❌ |
| Biometric lock (Face ID / fingerprint) | ✅ | ❌ | ❌ |
| Custom alert rules | ✅ | ❌ | ✅ |
| Webhook integrations (Slack/Discord/n8n) | ✅ | ✅ | ✅ |
| Scheduled container actions (cron) | ✅ | ❌ | ❌ |
| Remote exec from phone | ✅ (whitelisted) | ✅ | ✅ |
| Regex log search | ✅ | ✅ | ✅ |
| Visual system map | ✅ | ❌ | ❌ |
| Maintenance mode | ✅ | ❌ | ❌ |
| Prometheus metrics export | ✅ 16 metrics | ✅ | ✅ |
| Data integrations (Grafana, Prometheus) | ✅ | ❌ | ✅ |
| Memory footprint | ~22 MB | ~250 MB | ~1 GB+ |
| Kubernetes required | ❌ | ❌ | ✅ |
| Self-hosted | ✅ | ✅ | ✅ |

---

## Quick Start

You need a Linux server with Docker and `openssl`. Run these commands on the server:

```bash
# 1. Build the image from the source
docker build -t lagoon-cockpit "https://github.com/Lagoon-Tech-Systems/lagoon-cockpit.git#main:packages/api"

# 2. Create the keys, in a file only you can read. An existing file is left as it is
test -e cockpit.env || (umask 077; printf 'API_KEY=%s\nJWT_SECRET=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > cockpit.env)

# 3. Start Cockpit, reachable from this server only
docker run -d \
  --name cockpit \
  --restart unless-stopped \
  --env-file cockpit.env \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /proc:/host/proc:ro \
  -v cockpit_data:/app/data \
  -p 127.0.0.1:3000:3000 \
  lagoon-cockpit
```

Check it from the server with the CLI (needs Node.js):

```bash
npx lagoon-cockpit-cli connect http://127.0.0.1:3000 "$(sed -n 's/^API_KEY=//p' cockpit.env)"
npx lagoon-cockpit-cli overview
```

Keep `cockpit.env`. Its `JWT_SECRET` also encrypts the integration settings that Cockpit saves, so those cannot be read with a new one.

### Connect your phone

**Cockpit controls Docker, so whoever signs in to it can control the server. Do not publish port 3000 on a public address.** Docker can open a published port even when a firewall such as `ufw` blocks it. Use one of these:

- **A private network** (Tailscale or WireGuard, for example), with the server and the phone on it. Remove the container with `docker rm -f cockpit`, then run step 3 again with the server's private address in place of `127.0.0.1` in the `-p` line. In the Android app, connect to `http://<private address>:3000`. A page opened over `https://` in a browser cannot use this address.
- **An HTTPS reverse proxy** installed on the server itself, which forwards to `127.0.0.1:3000`. Add `TRUST_PROXY=1` to `cockpit.env`, remove the container with `docker rm -f cockpit` and run step 3 again. In the app, connect to the proxy's `https://` address.

The key to enter in the app is the `API_KEY` value in `cockpit.env`. Removing the container does not remove its data, which is in the `cockpit_data` volume.

### Update

```bash
docker build --pull --no-cache -t lagoon-cockpit "https://github.com/Lagoon-Tech-Systems/lagoon-cockpit.git#main:packages/api"
docker rm -f cockpit
```

Then run step 3 again, with the address you chose.

With [Docker Compose](#docker-compose), run `docker compose up -d` in place of `docker rm` and step 3. The same command applies a change to `cockpit.env` or to the address.

---

## Features

### Core (Community Edition — Free & Open Source)

| Feature | Description |
|---------|-------------|
| **Dashboard** | CPU, RAM, disk gauges with auto-refresh and problem detection |
| **Container Management** | Start, stop, restart, bulk ops, logs, exec |
| **Compose Stacks** | Manage Docker Compose stacks as groups |
| **Windows Support** | Services, processes, Event Log on Windows Server |
| **Multi-Server** | Connect up to 3 servers from one app |
| **Alert Rules** | Threshold-based alerts (CPU > 90% for 5 min) |
| **Webhooks** | Fire events to Slack, Discord, n8n |
| **Scheduled Actions** | Cron-based container automation |
| **Real-Time** | Server-Sent Events for live updates |
| **Metrics History** | 7-day CPU/RAM/disk trends with sparklines |
| **System Map** | Visual node-graph of infrastructure |
| **Network Topology** | Container networks with IPs |
| **Disk Management** | Breakdown by category, system prune |
| **SSL Monitoring** | Certificate expiry countdown |
| **Endpoint Probing** | HTTP health checks with response times |
| **Biometric Lock** | Face ID / fingerprint with auto-lock |
| **CLI Tool** | Overview, containers, stacks, logs and exec from a terminal |
| **Prometheus Export** | 16 metrics at `/metrics` |
| **Data Integrations** | Connect Prometheus, Grafana, or any JSON API |

### Pro & Enterprise

Incidents, status pages, uptime monitoring, SLA tracking and ChatOps are extensions in `packages/api/extensions`. They need a license key, and no Docker image built from this repository includes them.

| Feature | Pro | Enterprise |
|---------|-----|-----------|
| Incident Management | Yes | Yes |
| Status Pages (public JSON feed) | 3 | Unlimited |
| Uptime Monitoring | 25 endpoints | Unlimited |
| SLA Tracking | Yes | Yes |
| ChatOps (messages you send yourself) | Telegram + Slack | Telegram + Slack |
| Multi-Server | 20 servers | Unlimited |
| RBAC (admin, operator, viewer) | 5 users | Unlimited |
| Audit Trail | 90 days, or what `AUDIT_RETENTION_DAYS` sets | 90 days, or what `AUDIT_RETENTION_DAYS` sets |
| Data Integrations | 10 | Unlimited |

---

## Architecture

```
Mobile App (iOS/Android)          CLI Tool
         \                        /
          \                      /
           +----- REST API -----+
                    |
            Cockpit API Agent        Windows Agent
           (Node.js + SQLite)       (Python + Flask)
                    |                     |
            Docker Engine            Windows Services
```

- **Mobile App**: Expo 55 / React Native / React 19
- **API**: Express + SQLite + Docker Engine API (22 MB container)
- **CLI**: Zero-dep Node.js, installable via `npx`
- **Windows Agent**: Python Flask + psutil + pywin32

---

## Security

Built for production environments. Security at every layer:

- **JWT auth** with token rotation and fingerprint binding
- **Rate limiting** with sliding window (global + per-endpoint)
- **JSON Schema validation** on all inputs
- **Helmet** security headers (CSP, HSTS, X-Frame-Options)
- **Strict CORS** with origin allowlist
- **Enhanced audit logging** (IP, user-agent, request fingerprint)
- **Non-root Docker container** with resource limits
- **Offline license validation** (no phone-home)
- **Secret scanning** in CI (TruffleHog)

See [SECURITY.md](SECURITY.md) for the full security architecture.

---

## Self-Hosting

### Docker Compose

Use this in place of step 3 of the [Quick Start](#quick-start), in the folder that holds `cockpit.env`. If you already ran step 3, remove that container first with `docker rm -f cockpit`: the data stays, and Compose uses the same volume. The same rule applies to the address under `ports`: loopback or private, never public.

```yaml
services:
  cockpit:
    image: lagoon-cockpit
    pull_policy: never # built in step 1 of the Quick Start
    restart: unless-stopped
    env_file: cockpit.env
    group_add:
      - "988" # replace with the number that `stat -c %g /var/run/docker.sock` prints
    ports:
      - "127.0.0.1:3000:3000"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - /proc:/host/proc:ro
      - cockpit_data:/app/data
    deploy:
      resources:
        limits:
          cpus: "0.25"
          memory: 256M

volumes:
  cockpit_data:
    name: cockpit_data
```

### Running a Given Commit

`latest` and the version tags follow the releases. Every commit on `main` also has its own image, built and checked by CI, named after the commit. Pulling these images needs a GitHub account with access to them for now ([#176](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/issues/176)). Without one, build from the source as in the [Quick Start](#quick-start).

```bash
docker pull ghcr.io/lagoon-tech-systems/cockpit:sha-<full commit id>
```

The image carries its commit in the label `org.opencontainers.image.revision`, so you can read what a host is running:

```bash
docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' <container>
```

### Environment Variables

```bash
# Required
API_KEY=your-secret-key
JWT_SECRET=random-64-char-string

# Optional
AUTH_MODE=key              # "key" or "users" (multi-user RBAC)
SERVER_NAME=Production VPS
LICENSE_KEY=               # Pro/Enterprise license (CE if empty)
FORCE_HTTPS=false
TRUST_PROXY=0              # Number of reverse proxies in front of the API
CORS_ORIGINS=              # Comma-separated allowed origins
```

See [.env.example](packages/api/.env.example) for all options.

**Behind a reverse proxy, set `TRUST_PROXY=1`.** The default is 0, which ignores forwarded-address headers so that a direct caller cannot pick its own address. With 0 behind a proxy, every caller shares the proxy's address: a few wrong logins from anyone lock everyone out for 15 minutes, and the API sees every request as plain HTTP. An install that already runs behind a proxy needs this setting when it upgrades.

### Deploy a Commit & Roll Back

```bash
# Deploy the image CI published for one commit of main
./scripts/deploy.sh <full commit id>

# Go back to the image that ran before
./scripts/deploy.sh --rollback
```

The deploy script never builds. It refuses a commit that is not on `main`, pulls that commit's image, and refuses it if its revision label is another commit. It keeps the image that ran before, starts the new one, and waits for the container's health check (`/health` checks API + DB + Docker). If the new container does not become healthy, it starts the previous image again. The container is recreated, so expect a few seconds without the API.

Each run ends with one line to keep as the deploy record: the commit, the time, the health result and whether it went back.

If the Docker group on your host is not `988` (`getent group docker`), set `DOCKER_GID` to its id so the agent can read the Docker socket. To use other compose files, list them in `COCKPIT_COMPOSE_FILES`, separated by `:`. The service in them must take its image from `COCKPIT_IMAGE` (`image: ${COCKPIT_IMAGE:-...}`), as the `docker-compose.yml` at the root does: the script asks Compose which image it would start, and stops before touching anything if it is not the one asked for.

---

## Data Integrations

Cockpit natively pulls data from external monitoring sources:

| Adapter | Edition | Protocol |
|---------|---------|----------|
| Prometheus | CE | HTTP (PromQL queries + alerts) |
| Grafana | CE | HTTP API (alerts + annotations) |
| Generic HTTP/JSON | CE | Any REST API with field mappings |
| Datadog | Pro | Datadog API |
| CloudWatch | Pro | AWS API |
| PagerDuty | Pro | PagerDuty API |

```bash
# Add a Prometheus integration via CLI
curl -X POST http://localhost:3000/api/integrations \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"adapter":"prometheus","name":"My Prom","config":{"url":"http://prometheus:9090"}}'
```

Integrations refuse private and internal addresses by default. For a source on the same private network, like the example above, set `INTEGRATIONS_ALLOW_PRIVATE=true`. The setting opens private networks (10.x, 172.16 to 172.31, 192.168.x, 100.64 to 100.127, and IPv6 unique local); loopback, link-local and cloud metadata addresses stay refused. Webhooks stay closed either way.

---

## Prometheus & Grafana

Cockpit exports 16 metrics at `/metrics` for Prometheus scraping. Set `METRICS_TOKEN` first: the endpoint refuses every caller until it is set.

```yaml
- job_name: 'cockpit'
  scrape_interval: 30s
  static_configs:
    - targets: ['cockpit:3000']
  metrics_path: '/metrics'
  authorization:
    type: Bearer
    credentials: your-metrics-token
```

---

## Resource Footprint

| Metric | Value |
|--------|-------|
| Memory usage | ~22 MB / 256 MB limit |
| CPU usage | ~0% at idle |
| Image size | ~290 MB on disk (node:22-alpine) |
| Dependencies | 5 npm packages |
| Startup time | < 2 seconds |

---

## Install

### Android APK

Download the latest APK from [GitHub Releases](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/releases/latest).

```bash
# Verify checksum
sha256sum -c CHECKSUMS.sha256
```

> You may need to enable "Install from unknown sources" in your Android settings.

### Docker (Self-Host the API)

See [Quick Start](#quick-start) above.

---

## Contributing

Bug reports and ideas are welcome as [issues](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/issues). Code contributions are not accepted for now: a pull request from outside the project will be closed without being merged. To report a vulnerability, follow the [Security Policy](SECURITY.md) and do not open a public issue.

To run the project on your own machine:

```bash
# Development setup
git clone https://github.com/Lagoon-Tech-Systems/lagoon-cockpit.git
cd lagoon-cockpit
npm install
cd packages/api && npm run dev    # API with hot reload
cd packages/app && npm start      # Expo dev server
```

---

## License

Community Edition: [AGPL-3.0](LICENSE)
CLI Tool: [AGPL-3.0](LICENSE)
Pro/Enterprise: Commercial License

---

<div align="center">

**Built with ❤️ in Abidjan, Côte d'Ivoire by [Lagoon Tech Systems](https://lagoontechsystems.com)**

[⭐ Star this repo](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit) · [🐛 Report a Bug](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/issues) · [💡 Request a Feature](https://github.com/Lagoon-Tech-Systems/lagoon-cockpit/issues)

</div>

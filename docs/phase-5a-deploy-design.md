# Phase 5a: First public deploy on one EC2 instance

Status: **accepted** (2026-12-04). All recommended options chosen (§13). Implementation starts later.

**This is a portfolio project, not a service that stays up.** The AWS resources run only during a session: Jeet starts the instance before testing (e.g. before a push to `main`) and stops it afterwards. §11 describes how that works and what it changes.

**Goal:** put the Phase 1 app on the public internet at the lowest cost, using parts that carry over to the Phase 5 setup (ECS Fargate, RDS, ALB) instead of being thrown away.

**Ownership:** this phase is mostly boilerplate (Dockerfiles, compose, Caddyfile, Terraform, GitHub Actions). Claude writes it and walks Jeet through every line. Jeet makes every choice in this doc and must be able to explain each one without notes.

**Done when:**
- `https://chat.jeetdev.com` serves the frontend. Two browsers on different networks can sign up, chat live over `wss://`, reload, and see history.
- A push to `main` runs the tests and, if the instance is on, deploys with no manual steps. If it is off, the next start comes up on that version (§11).
- One command starts the whole thing and one command stops it (§11).
- A backup has been restored into a scratch database at least once.
- The README has a deploy section with a diagram and the real monthly cost.

---

## 1. What runs on the box

One EC2 instance running Docker Compose with four containers:

```
                 Internet
                    │  :443 (and :80 → redirect)
             ┌──────▼──────┐
             │    Caddy    │  TLS (Let's Encrypt), reverse proxy
             └──┬───────┬──┘
      chat.     │       │  api.chat.      (.jeetdev.com)
         ┌──────▼──┐ ┌──▼───────┐
         │ Next.js │ │ Go server│── /ws upgrades pass straight through
         │  :3000  │ │  :8080   │
         └─────────┘ └────┬─────┘
                          │ compose network only (no published port)
                     ┌────▼─────┐
                     │ Postgres │── data on the EBS root volume
                     └──────────┘
```

- Only Caddy publishes ports (80 and 443). Postgres, the Go server and Next.js are reachable only on the internal Docker network.
- **Why containers on one box, and not install-everything-on-the-host:** the same images later run on ECS unchanged. Only Postgres moves (to RDS), and that is just a different `DATABASE_URL`.

### Why two subdomains and not one domain with paths

Phase 0 §6 already chose two subdomains (`app.x.com` + `api.x.com`). With `jeetdev.com` they are **`chat.jeetdev.com`** (frontend) and **`api.chat.jeetdev.com`** (API), which leaves the root domain free for a portfolio site and mirrors the local `*.chat.localhost` setup. Two reasons for subdomains:
1. **Same site, so `SameSite=Lax` works.** The two subdomains share a registrable domain, so the browser sends the session cookie on `fetch(..., {credentials: "include"})` and on the WebSocket handshake. No `SameSite=None`, no CSRF tokens.
2. **No route collisions.** The API has `/login`, `/signup` and `/rooms`, and the frontend probably has pages with the same paths. Path-prefixing the API (`/api/...`) would mean changing every backend route or adding prefix-stripping in the proxy, for no gain.

**Decision A: domain.** Options:
- **Buy a cheap domain** (about $10–15 a year, e.g. Cloudflare Registrar or Porkbun). Recommended: you need one for the portfolio anyway, and it works the same way in Phase 5.
- **Free hostname from an IP** (`sslip.io`, `nip.io`) or **DuckDNS**. Costs nothing, but check whether the domain is on the [Public Suffix List](https://publicsuffix.org/). If it is, `app.` and `api.` count as *different sites*, and the `Lax` cookie stops being sent. That would break auth.
- **Route 53** for DNS costs $0.50 a month per hosted zone. You don't need it if the registrar provides DNS.

**Chosen (2026-12-12):** `jeetdev.com`, bought at Cloudflare Registrar, DNS at Cloudflare. Both records are **DNS-only (grey cloud), not proxied**: Caddy gets its own Let's Encrypt certificates, and WebSockets reach the box directly with no Cloudflare timeouts in between.

---

## 2. TLS and the reverse proxy

| Option | For | Against |
|---|---|---|
| **Caddy** (recommended) | Automatic Let's Encrypt certificates and renewal; WebSocket proxying works with no extra config; a Caddyfile is about 10 lines | One more container |
| nginx + certbot | Very common; you may be asked about it | Renewal cron, explicit `Upgrade`/`Connection` headers for WebSockets, more config to get wrong |
| ALB + ACM certificate | What Phase 5 uses; certificates are free | ALB costs about $16–20 a month minimum, which is more than the instance. Wasteful for one box |

Things to know for the interview, whatever the choice:
- WebSocket upgrades are an HTTP/1.1 `GET` with `Upgrade: websocket`. The proxy must forward that header and then pipe bytes in both directions. Caddy does this automatically.
- **Idle timeouts.** Proxies close idle connections. The server ping every 20 s (Phase 1 §3.2) keeps the socket busy, so this doesn't bite. Same story with the ALB's 60 s idle timeout in Phase 5.
- Restarting Caddy drops every WebSocket. Clients reconnect and catch up with `?after=` (Phase 1 §4). This is the guarantee from Phase 2 doing its job.

---

## 3. Instance

**Decision B: instance size and architecture.**
- **`t4g.small`** (ARM/Graviton, 2 vCPU, 2 GB) — recommended. About 20% cheaper than the x86 equivalent. 2 GB fits Postgres, Next.js, Go and Caddy with room to spare.
- `t4g.micro` (1 GB) is half the price but tight once Next.js and Postgres are both warm. Add swap if you try it.
- ARM means the images must be built for `linux/arm64`. GitHub provides free ARM runners for public repos (`ubuntu-24.04-arm`), so CI builds natively, without QEMU emulation.

Don't build images on the box. A Next.js build can use more than 1 GB of memory, and the build tools have no business on a production machine. CI builds, the box only pulls.

**Storage:** a 20 GB `gp3` root volume holds the OS, the images and the Postgres data.

**Decision C: region.** Choose the one nearest to you and your likely users. **Chosen: `ap-south-1` (Mumbai).**

**Public IP: no Elastic IP (decision J).** AWS charges for every public IPv4 address, about $0.005 an hour. An Elastic IP is billed all month, even while the instance is stopped (about $3.60). An auto-assigned public IP is billed only while the instance runs (about $0.20 at 40 hours), but it changes on every start. Since the instance is off most of the time (§11), we take the auto-assigned IP and update DNS on every start. Caddy's certificates belong to the hostnames, not the IP, so a new IP does not trigger new certificates.

---

## 4. Postgres on the box (and backups)

Running Postgres yourself instead of RDS saves about $15+ a month. Costs you take on:
- **Backups.** Postgres data lives on the EBS volume. If the volume dies or you `docker compose down -v` by mistake, all data is gone.
- **Upgrades and tuning** are on you (not a concern at this scale).

**Decision D: backups.**
- **EBS snapshots** through Data Lifecycle Manager: daily, keep 7. Recommended. No code, and snapshots are incremental, so they are cheap. They are *crash-consistent*: restoring one is like recovering from a power cut, which Postgres's WAL is designed to survive.
- **`pg_dump` to S3** with a cron job: a logical backup you can restore anywhere, including into RDS later. More moving parts.
- Both, if you want the RDS migration path ready.

The "done when" includes **restoring a backup once**. A backup that has never been restored is a guess.

**Restore drill, done 2027-01-02:**
1. Created a `gp3` volume from the newest daily snapshot, in the instance's AZ, and attached it as a second disk. It must not carry the `Backup=daily` tag, or the copy gets backed up too.
2. Mounted it with `nouuid`, because XFS refuses a second filesystem with the same ID as the live root disk.
3. Started a throwaway `postgres:17` container with no network on the restored `chat_pgdata` directory.
4. Compared it with the live database: same number of users, rooms and messages, same newest message, and `last_seq` equal to the message count in every room.
5. Unmounted, detached and deleted the copy. The instance must not reboot while the copy is attached: with two identical root disks it could boot from the wrong one.

**What it did not prove:** the snapshot was taken while the instance was off, so Postgres had shut down cleanly and had no WAL to replay. This is the usual case here, but restoring a snapshot of a *running* database is still untested. Moving the app onto a restored disk was not tested either.

**Data at risk:** up to about a day, because snapshots are daily.

---

## 5. Images and how a deploy happens

### Images
- **Backend:** multi-stage build. Stage 1 runs `go build` with `CGO_ENABLED=0`. Stage 2 is `gcr.io/distroless/static` with only the binary: no shell, no package manager, a few MB in size, and almost nothing to attack.
- **Frontend:** Next.js `output: "standalone"`, which copies only the files the server needs. Runs on `node:<lts>-alpine`.
  - **Gotcha:** `NEXT_PUBLIC_API_URL` is inlined into the JavaScript bundle **at build time**, not read at runtime. CI has to pass it as a build argument (`https://api.chat.jeetdev.com`). Changing it means rebuilding the image.
- **Migrations:** the official `migrate/migrate` image with `backend/migrations` mounted (or copied into a small image). It runs as a one-off container before the new server starts.

### Registry
**Decision E:**
- **ECR** (recommended): stays inside AWS. The instance pulls using its IAM role, so no registry password lives on the box. Storage costs a few cents a month.
- **GHCR:** free for public images, simpler from GitHub Actions, but the box needs a token to pull private images.

### Deploy trigger
**Decision F:**
- **SSM Run Command** (recommended): GitHub Actions authenticates to AWS with **OIDC** (no long-lived AWS keys stored in GitHub), then tells the instance through Systems Manager to run the deploy script. **Port 22 stays closed.** You get into the box with SSM Session Manager instead of SSH.
- **SSH from Actions:** simpler to understand, but port 22 must be open to GitHub's IP ranges (effectively the whole internet), and a private key lives in GitHub secrets.

### The deploy script (on the box)
1. Pull the new images (tagged with the git SHA, never `latest`, so you always know what is running and can roll back to a previous SHA).
2. Run migrations: `docker compose run --rm migrate up`. If they fail, stop here, and the old version keeps running.
3. `docker compose up -d` recreates only the containers whose image changed.

**Downtime:** a few seconds while the Go container restarts. Every open socket drops, clients reconnect and catch up. Zero-downtime deploys need two instances behind a load balancer, which is Phase 5.

**Migrations must stay backwards compatible** (expand, then contract): during the gap between step 2 and step 3, the *old* code runs against the *new* schema. Never drop or rename a column in the same deploy as the code that stops using it.

---

## 6. Secrets and config

The server reads everything from environment variables (`internal/config`). Production values:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `postgres://chat:<password>@postgres:5432/chat?sslmode=disable` (plain text inside the Docker network) |
| `ALLOWED_ORIGINS` | `https://chat.jeetdev.com` (used by CORS and the WebSocket Origin check) |
| `COOKIE_SECURE` | `true` |
| `SESSION_TTL` | `720h` |

**Decision G: where the Postgres password lives.**
- **SSM Parameter Store `SecureString`** (recommended): free on the standard tier, encrypted with KMS, readable only by the instance's IAM role. The deploy script reads it and writes the `.env` file for compose.
- **An `.env` file you create on the box by hand:** fine to start with, but the secret is then only on that one disk and in your memory.
- Secrets Manager: about $0.40 per secret per month, and its main feature (automatic rotation) isn't needed here.

---

## 7. Infrastructure as code

**Decision H:**
- **Terraform** (recommended): VPC (the default one is fine), security group (80/443 in, nothing else), instance with an IAM role (SSM, ECR pull, Parameter Store read) and an auto-assigned public IP (no Elastic IP, §3), ECR repositories with a lifecycle policy (keep the last 10 images), the DLM backup policy, the GitHub OIDC role, the idle-stop alarm (§11), and a budget action that stops the instance at $10 (§10). Roughly 150 lines. This is the AWS learning this project exists for, and Phase 5 extends the same code.
- **Console clicks first**, then Terraform: faster the first time, but it can't be reproduced or reviewed, and you would end up doing the work twice.

Terraform state: an S3 bucket (with native S3 locking) costs pennies. A local state file works too, but losing it means Terraform no longer knows what it created.

The box itself is set up by **user data** (cloud-init) on first boot: install Docker and the compose plugin, create the app directory, enable the SSM agent (preinstalled on Amazon Linux 2023).

---

## 8. CI

Two jobs in GitHub Actions:
1. **On every push and pull request:** `go vet`, `staticcheck`, `go test -race ./...` against a Postgres service container (migrated with `golang-migrate`); frontend `pnpm lint` and `pnpm build`.
2. **On push to `main`, after job 1 passes:** build both images for `arm64`, push them to the registry, record the SHA as the version to run, then deploy (§5) **only if the instance is running** (§11).

Get job 1 green before writing job 2.

---

## 9. Logs and monitoring

**Decision I:**
- **Docker `json-file` driver with rotation** (`max-size`, `max-file`): free, read with `docker compose logs` over Session Manager. Enough for a portfolio project.
- **`awslogs` driver to CloudWatch Logs:** searchable from the console, and you can query the `slog` JSON fields with Logs Insights. A few cents to a few dollars a month at this volume. Good practice for Phase 5, where ECS uses it anyway.

A minimal alarm worth having either way: a CloudWatch alarm on the EC2 status check that emails you.

---

## 10. Cost estimate (to replace with real numbers once running)

The instance runs only during sessions (§11). The estimate assumes about 40 hours a month.

| Item | Always on (for comparison) | Our usage (~40 h/month) |
|---|---|---|
| `t4g.small` on demand (~$0.017/h) | ~$12 | ~$0.70 |
| 20 GB gp3 (billed even when stopped) | ~$1.80 | ~$1.80 |
| Public IPv4 (auto-assigned; billed only while running) | ~$3.60 | ~$0.20 |
| EBS snapshots (7 daily, incremental) | < $1 | < $1 |
| ECR, Parameter Store, S3 state | < $0.50 | < $0.50 |
| Data transfer out (first 100 GB free) | ~$0 | ~$0 |
| Domain (`.com` at Cloudflare, at cost) | ~$0.85 (yearly fee spread out) | ~$0.85 |
| **Total** | **about $19–20** | **about $4–5** |

Prices are approximate for `ap-south-1`. Check them with the AWS Pricing Calculator before writing the README. With the instance mostly stopped, the **EBS volume is the biggest cost**. Dropping the Elastic IP (§3) took the total from about $7–8 to about $4–5.

**No credits:** this account received no sign-up credits, so every cost is real money. Guard rails, set up before creating anything:
- **Budgets:** $5 a month (alerts at 50%, 80% and 100% actual, and 100% forecast) and $10 as the "something is wrong" alarm.
- **Budget action** on the $10 budget: stop the EC2 instance automatically (Terraform, since it needs the instance ID).
- **Cost Anomaly Detection:** daily email when spend is $1 above expected.
- **The idle-stop alarm** (§11) and the **ECR lifecycle policy** (§7).
- **Never created here:** NAT gateway (~$32/month), load balancer (~$16+/month), RDS, interface VPC endpoints. Each would cost more than everything above combined.

---

## 11. Running only when needed (start/stop)

Only the instance is turned on and off. Everything else (EBS volume, ECR, Parameter Store, snapshots, Terraform state, DNS records) stays, because together it costs a few dollars a month and keeps each start quick and identical.

**Why stop the instance and not `terraform destroy` everything:** destroying would also delete the database volume (or need snapshot/restore on every session), change the IP, and trigger a fresh TLS certificate each time. Stopping keeps the disk, so Postgres data and Caddy's certificates survive, and a start takes about a minute.

### The commands
- **`make aws-up`:** `aws ec2 start-instances`, wait until the instance is running, read its new public IP, update the A records for `chat.jeetdev.com` and `api.chat.jeetdev.com` through the Cloudflare API (TTL 60 s), wait until the SSM agent is online and the names resolve to the new IP, then print the URL.
- **`make aws-down`:** `aws ec2 stop-instances`, wait until it is stopped.

They run from your machine with your own AWS credentials. Terraform is only for creating or changing infrastructure, not for daily on/off.

### What happens on start
- Docker starts on boot, and the containers come back on their own (`restart: unless-stopped`).
- A **systemd unit runs the deploy script on boot.** The script reads the version to run from Parameter Store (`/chat/deploy/image-tag`, written by CI). So if you pushed to `main` while the instance was off, it comes up on that version, not the old one.

### What this changes in CI
CI job 2 always builds and pushes the images and writes the SHA to Parameter Store. Then it checks the instance state:
- **Running:** deploy through SSM as in §5.
- **Stopped:** skip the deploy step, without failing the run, and leave a note in the job summary. The next start picks up the new version.

CI never starts the instance. Turning it on is always a choice you make.

### Things to know
- **No Elastic IP, so DNS moves on every start.** The Elastic IP would cost about $3.60 a month to keep an address that is unused 95% of the time. Instead `make aws-up` rewrites the DNS records, and a 60 s TTL means browsers follow within about a minute. The Cloudflare API token is scoped to *DNS edit on `jeetdev.com` only* and lives on your laptop (outside the repo), never on the box or in CI.
- **Caddy may start before DNS points at the new IP.** If its first certificate attempt fails, it retries on its own. This only matters on the very first start, because afterwards the certificates are already on disk.
- **Caddy's certificate must persist** (a named volume for its `/data` directory). Let's Encrypt allows only 5 certificates for the same set of hostnames per week. Requesting a fresh one on every start would hit that limit.
- **Daily snapshots still run** while the instance is stopped. They are incremental, so unchanged days cost almost nothing.
- **Safety net for forgetting `aws-down`:** a CloudWatch alarm on the instance, *peak CPU below 5% in every 5-minute window for 3 hours → stop instance*. It uses the peak (Maximum), not the average, so a single page load resets the clock. It started at 1 hour, which stopped the instance in the middle of a working session (2026-12-28). The stop action is built into EC2 alarms; the alarm costs about $0.10 a month. Plus the budget alert from §10.
- **A start can fail with `InsufficientInstanceCapacity`.** A stopped instance gives up its slot on the host, and it can only restart in the same AZ (its root volume and network interface live there). In December 2026 `t4g.small` had no capacity in the instance's AZ for several days. The quick way out is to start it for that session as another arm64 type (`modify-instance-attribute`, e.g. `t4g.medium`), then switch back, because Terraform will otherwise report drift. Moving AZ means replacing the instance. `make aws-up` should catch this error and say so clearly.
- **The public link is down most of the time.** The README should say so (e.g. "live demo available on request"), and include a short screen recording so a reader can see it working without the instance being on.

---

## 12. Things this deploy does not handle (on purpose)

Interviewers will ask "what happens if…", so know the answers:
- **The instance dies:** the site is down until it is replaced. Data survives if the EBS volume survives, and at most a day is lost if you restore a snapshot. Fix: Phase 5 (RDS Multi-AZ, several ECS tasks).
- **Deploys drop all sockets:** see §5. Fix: two instances behind a load balancer, plus draining WebSockets on shutdown (Phase 6; `main.go` notes that `Shutdown` does not close hijacked connections).
- **One box caps concurrent connections:** finding that cap is Phase 4.
- **No rate limiting yet:** signup and login can be hammered. Phase 6 adds `go-rate-limiter`.

---

## 13. Decisions (accepted 2026-12-04)

| | Decision | Chosen |
|---|---|---|
| A | Domain | `jeetdev.com` at Cloudflare Registrar, DNS-only records: `chat.` (frontend) and `api.chat.` (API) |
| B | Instance | `t4g.small`, ARM, 20 GB gp3 |
| C | Region | `ap-south-1` (Mumbai) |
| D | Backups | Daily EBS snapshots through DLM, keep 7 |
| E | Registry | ECR |
| F | Deploy trigger | GitHub OIDC → SSM Run Command, port 22 closed |
| G | Secrets | SSM Parameter Store `SecureString` |
| H | Infrastructure | Terraform from the start, state in S3 |
| I | Logs | `json-file` with rotation now, CloudWatch in Phase 5 |
| J | Public IP (2026-12-12) | No Elastic IP; `make aws-up` updates Cloudflare DNS with the new IP |

## Build order

1. AWS account: budget alert, then an IAM user/SSO for yourself (not the root user). *Done 2026-12-09.*
2. Backend Dockerfile + production compose + Caddyfile; run the whole stack locally with `docker compose`. *Done.*
3. Frontend Dockerfile (`output: "standalone"`). *Done.*
4. CI job 1 (tests). *Done.*
5. Terraform (including the idle-stop alarm and the budget action); boot the instance; deploy by hand once through SSM. *Done 2026-12-28.*
6. `make aws-up` / `make aws-down` (with the Cloudflare DNS update) and the deploy-on-boot systemd unit (§11). *Done; deploy-on-boot proven 2027-01-02.*
7. CI job 2 (build, push, record the SHA, deploy if running). *Done 2026-12-30.*
8. Backup restore drill (*done 2027-01-02*), README section, real cost.

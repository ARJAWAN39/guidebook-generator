# Developer — SOP & Training Guide

## 1. Role Overview & Technical Scope

As a **Developer**, you own full platform reliability: Playwright capture worker health, Redis/BullMQ queue triage, AI provider keys and fallback routing, scan diagnostics, audit logs, and privileged account management.

| Area | Route | Responsibility |
| --- | --- | --- |
| System Console | `/dashboard` | Live telemetry, PostgreSQL latency, BullMQ queue depth, MinIO vault status |
| Scan Diagnostics | `/scans/[id]/safety-log`, `/plan`, `/understanding` | Step-by-step Playwright trace, AI Vision healing, runtime timings & memory |
| Capture Engine & AI | `/worker` | Restart Playwright container, manage encrypted AI keys, custom endpoints & quotas |
| Activity Audit Log | `/activity` | Review account, auth, worker restart, and AI config change history |
| Team Governance | `/team`, `/team/new` | Full role control including creating/managing **Developer** accounts |

> Only grant the **Developer** role to engineers who manage infrastructure. API keys saved in Capture Engine are encrypted at rest with AES-256-GCM.

## 2. System Console & Telemetry

### 2.1 Read live platform health

1. Open **Activity** to inspect the chronological security and system audit trail.
2. Open **Engine** to control the Playwright worker container and AI provider routing.
3. Check **Handover readiness** and **Priority handover folios** to spot partial or failed scans needing technical triage.
4. Inspect **Runtime nodes** for Playwright worker uptime, BullMQ active/waiting/failed counts, PostgreSQL latency, and MinIO AES-256 vault status.

![Figure 2.1 — Developer System Console](images/11-dev-console.png)

*Figure 2.1 — System console navigation, handover readiness, and runtime nodes*

## 3. Diagnose Partial or Failed Scans

### 3.1 Inspect Execution, Safety Log & Runtime Profile

1. Open any scan and use the diagnostic tabs (**Guidebook**, **Screenshots**, **System understanding**, **Safety log**, plus **Capture plan** / **Missing figures** when present).
2. Review the top summary strip (**Verified steps**, **AI healed**, **Warnings and failures**, **Guarded links**) to isolate whether an issue was DOM-related, vision-healed, or blocked by read-only guards.
3. Inspect the **Runtime profile** card for per-stage timings (`auth`, `discovery-dom`, `capture-all`, `synthesis`) and worker memory (`RSS`, `heap`, host RAM, swap usage) to identify slow client sites or memory pressure.

![Figure 3.1 — Scan Execution, Safety Log & Runtime Profile](images/12-dev-diagnostics.png)

*Figure 3.1 — Developer diagnostics tabs, step counters, and runtime profile breakdown*

*Tip: If all screenshots succeeded (`Screenshots` tab is complete) and only synthesis failed or looks off, click **Regenerate** in the header instead of re-running the full browser capture.*

## 4. Manage Capture Engine & AI Providers

### 4.1 Control the Playwright worker and configure AI routing

1. Click **Restart worker** if the Playwright container is hung or after updating worker environment variables (requires confirmation).
2. Click **Check live status** to run live quota/health pings across all configured AI providers and inspect fallback order (`Gemini → Groq → NVIDIA NIM → Custom`).
3. Click **+ Add provider** to connect any custom OpenAI-compatible endpoint (`Provider name`, `Base URL`, `Model ID`, `API key`), or select any provider card on the left to rotate its key, change its model, run **Test**, and click **Save changes**.

![Figure 4.1 — Capture Engine & AI Provider Studio](images/13-dev-worker-engine.png)

*Figure 4.1 — Playwright worker controls and encrypted AI provider configuration*

> Always keep at least **two** healthy providers configured so automatic fallback keeps synthesis running if the primary provider hits rate limits.

## 5. Audit Activity & Manage Privileged Access

### 5.1 Review the workspace audit log

1. Filter events by **All**, **Team & access**, **Auth**, or **Engine**, or search by actor/action.
2. Inspect the table for who performed each action (**Actor & role**), the exact event (**AI Config Updated**, **Worker Restarted**, **Member Added**, **Access Disabled**, **Recovery Key Reset**), target resource, and timestamp.

![Figure 5.1 — Workspace Activity Audit Log](images/14-dev-activity-log.png)

*Figure 5.1 — Chronological audit log of access, auth, and engine events*

### 5.2 Manage accounts (including Developer access)

1. Use role filters (**All**, **Web designers**, **Administrators**, **Developers**, **Disabled**) to audit active seats.
2. Click **+ Add member** to provision any role (only Developers can assign the Developer role).
3. Use the **Member passport** panel to change roles, suspend accounts, or reset recovery keys.

![Figure 5.2 — Team directory and Member passport](images/09-team-access.png)

*Figure 5.2 — Team access control and Member passport*

## 6. Incident Runbook

| Symptom | Diagnostic Check | Resolution |
| --- | --- | --- |
| Scans stay queued indefinitely | Check **Runtime nodes → Playwright worker** & **BullMQ queue** on `/dashboard` | Open `/worker` → **Restart worker**; verify Redis/container health |
| Synthesis fails with rate-limit or auth error | Open `/worker` → **Check live status** to see failing provider | Rotate API key, switch **Primary AI**, or add backup OpenAI-compatible provider |
| Single client site produces partial figures | Open scan → **Safety log** & **Runtime profile** to spot timed-out step | Check client site speed/WAF, use **Recapture** or **Regenerate** once fixed |
| Worker memory / swap climbing above 75% | Check **Runtime profile → Memory snapshot** on recent scans | Confirm `workerConcurrency=1`, restart worker between heavy batches |
| Unauthorized login or role change suspected | Open `/activity` → filter **Auth** & **Team & access** | Suspend account in `/team` (immediately revokes active sessions) & rotate keys |

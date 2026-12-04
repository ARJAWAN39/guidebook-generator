# Administrator — SOP & Training Guide

## 1. Role Overview & Governance

As an **Administrator**, you oversee all client guidebooks across the design team, verify handover readiness, and manage **Web Designer** and **Administrator** accounts.

| Capability | Access | Notes |
| --- | --- | --- |
| View & export all team guidebooks | Allowed | Full workspace visibility across every designer |
| Start captures, regenerate & download PDFs | Allowed | Same capture and review tools as Web Designer |
| Create & manage Web Designers and Admins | Allowed | Issue recovery codes, change roles, suspend or remove accounts |
| View or modify Developer accounts | Restricted | Developer accounts are hidden from Admin directory |
| Activity audit log & Worker Engine (`/activity`, `/worker`) | Restricted | Developer-only infrastructure controls |
| Technical diagnostics (`/plan`, `/understanding`, `/safety-log`) | Restricted | Escalate scan failures to Developer |

> Every role change, account suspension, or recovery key reset takes effect immediately and revokes active sessions for that member.

## 2. Sign In & Workspace Overview

### 2.1 Sign in to your Administrator account

1. Enter your **Username** and **Password** at `https://guidebook.six.my/login`.
2. Click **Sign in** to open the workspace Overview.
3. Use **Reset password** with your 20-character recovery key if you ever get locked out.
4. Use the top-right **lamp cord** to toggle Light or Dark mode.

![Figure 2.1 — Sign in screen](images/01-login.png)

*Figure 2.1 — Sign in screen and theme pull-cord control*

### 2.2 Monitor workspace handover readiness

1. Open **Team** in the top navigation bar to add or manage workspace members.
2. Check the top metrics ledger for **Ready manuals**, **Needs follow-up**, and active **Team** count.
3. Review **Priority handover folios** to spot partial captures that need repair before client delivery.

![Figure 2.2 — Administrator Overview dashboard](images/07-admin-dashboard.png)

*Figure 2.2 — Workspace-wide handover readiness and priority folios*

## 3. Review & Export Team Guidebooks

### 3.1 Filter and audit the Guidebooks archive

1. Filter manuals by **All**, **Ready**, or **Needs follow-up** to focus on pending client handovers.
2. Type a client name or domain into **Filter client or domain** (or press `/` from any page) and toggle between grid and list views.
3. Click **Open** on any ready manual to review and export, or **Repair** on partial runs.

![Figure 3.1 — Client guidebooks library](images/08-guidebooks-library.png)

*Figure 3.1 — Workspace-wide guidebooks archive and filters*

### 3.2 Final QA check & PDF export

1. Confirm the manual shows **Ready for handover** and return to the archive anytime via **← Guidebooks**.
2. Click **Download PDF** to generate the final client PDF, or click **Regenerate** to refresh written copy from existing screenshots.
3. Check the **Screenshots** count and browse **PDF print preview** (identical to the exported A4 PDF) before sending to the client.

![Figure 3.2 — Final guidebook preview and PDF export](images/05-guidebook-preview.png)

*Figure 3.2 — Print-matched PDF preview and export toolbar*

*Tip: Use **Regenerate** whenever only wording needs updating — it reuses cached screenshots and completes in seconds.*

## 4. Team Onboarding & Access Management

### 4.1 Add a new team member

1. Open **Team → + Add member** and enter a unique **Username** (e.g., `designer_ali`).
2. Click **Generate strong** to create a 14-character temporary password (or enter a 12+ character password).
3. Choose the **Access role** (**Web designer** for standard capture/export, or **Administrator** for workspace governance) and click **Create account**.

![Figure 4.1 — Add team member form](images/10-team-add-member.png)

*Figure 4.1 — Creating a new Web Designer or Administrator login*

> Copy the one-time **Recovery code** displayed immediately after account creation and share both the temporary password and recovery code through a secure channel. Instruct the member to change their password on first login.

### 4.2 Change roles, suspend access, or reset recovery keys

1. Filter the directory by **All**, **Web designers**, **Administrators**, or **Disabled**, or search by name.
2. Click **+ Add member** to onboard new staff.
3. Select any member card to open the **Member passport** on the right — switch their role, **Suspend / Restore** access, **Reset recovery key** if they are locked out, or remove departed accounts.

![Figure 4.2 — Workspace team directory and member passport](images/09-team-access.png)

*Figure 4.2 — Team directory filters and right-hand Member passport inspector*

## 5. Governance & Escalation Quick Reference

| Situation | Administrator Action | Escalate To |
| --- | --- | --- |
| New designer joins the team | Create account via **Team → + Add member**, assign **Web designer**, deliver credentials securely | — |
| Staff leaves or changes role | Open **Member passport → Suspend** immediately (revokes active sessions) | — |
| Member locked out & lost recovery key | Open **Member passport → Reset recovery key** and issue the new one-time code | — |
| Multiple scans failing or stuck in queue | Confirm client site is reachable; avoid queuing duplicate scans | **Developer** (Worker / AI check) |
| Need audit trail of past logins or changes | Request audit export for the date range | **Developer** (`/activity`) |

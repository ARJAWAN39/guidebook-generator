# Web Designer — SOP & Training Guide

## 1. Role Overview & Access

As a **Web Designer**, you connect client WordPress websites, capture verified screenshots, review the generated manual, and export print-ready handover PDFs for your own projects.

| Capability | Access | Notes |
| --- | --- | --- |
| Start new WordPress captures | Allowed | Read-only browser capture — never modifies client sites |
| View & export your own guidebooks | Allowed | Preview matches the exported A4 PDF layout |
| Regenerate guidebook copy | Allowed | Rewrites text from cached screens without re-scanning |
| Manage own password & recovery key | Allowed | Available from the top-right account menu |
| View other designers' manuals or Team | Restricted | Contact an Administrator for workspace-wide access |
| System Console, Engine & Diagnostics | Restricted | Managed by the Developer role |

> Never share your Guidebook login or emergency recovery key. Keep client WordPress credentials strictly inside the encrypted capture form.

## 2. Sign In & Account Setup

### 2.1 Sign in to Guidebook Automation

1. Enter the **Username** and **Password** issued by your Administrator at `https://guidebook.six.my/login`.
2. Leave **Keep me signed in** checked on your work device, then click **Sign in**.
3. If you forgot your password, switch to **Reset password** and use your one-time 20-character recovery key.
4. Pull or click the top-right **lamp cord** anytime to switch between Light and Dark mode.

![Figure 2.1 — Sign in screen](images/01-login.png)

*Figure 2.1 — Sign in screen with numbered controls*

### 2.2 Update your password & save your recovery key

1. Open the top-right **Account menu → Change password & recovery**, then enter your current password and a new password (minimum 12 characters).
2. Store your one-time recovery key in a password manager. If lost, click **Rotate recovery key** to generate a fresh key and invalidate the old one immediately.

![Figure 2.2 — Account security settings](images/06-account-password.png)

*Figure 2.2 — Password update and recovery key rotation*

*Tip: Change your temporary password immediately after your first sign-in. Changing your password automatically signs out other active devices.*

## 3. Navigate Your Workspace

### 3.1 Use the Overview dashboard

1. Switch between **Overview** (summary & priority handovers) and **Guidebooks** (your full archive).
2. Press `/` anywhere to jump to **Search** and filter manuals by domain or client name.
3. Click **+ New capture** to connect a new client WordPress site.
4. Open your **Account menu** to update your password or sign out.

![Figure 3.1 — Web Designer Overview dashboard](images/02-designer-dashboard.png)

*Figure 3.1 — Web Designer workspace navigation and handover summary*

## 4. Capture a Client WordPress Site

### 4.1 Connect WordPress & start a capture

1. Enter the client's **Admin URL** (for example, `https://clientdomain.com/wp-admin`).
2. Enter the temporary WordPress **Username** and **Password** (Administrator or Editor access recommended).
3. Click **Start capture**. Credentials are encrypted in transit and the worker runs in strict read-only mode.

![Figure 4.1 — Connect a WordPress site](images/03-new-capture.png)

*Figure 4.1 — WordPress site connection form*

> The capture worker automatically blocks destructive actions such as deleting posts, deactivating plugins, or switching themes.

### 4.2 Monitor live progress

1. Confirm the target site title and overall completion percentage at the top.
2. Track the 11-stage pipeline on the left (**Signing in → Reading site structure → Capturing interface → Writing guidebook → Preparing PDF**) and live screen counts on the right.
3. Click **Cancel scan** only if you entered the wrong URL or need to stop a stalled run.

![Figure 4.2 — Live capture monitor](images/04-scan-monitor.png)

*Figure 4.2 — Real-time capture pipeline and live evidence counters*

*Tip: Standard WordPress + Elementor captures take 5–12 minutes. You can safely close the tab and check back later from Overview or Guidebooks.*

## 5. Review, Regenerate & Export PDF

### 5.1 Inspect the PDF-matched preview and download handover PDF

1. Check the handover status (**Ready for handover** or **Needs review**) and use **← Guidebooks** to return to your library.
2. Click **Download PDF** to export the print-ready A4 client manual, **Regenerate** to re-write instructions from cached screenshots without re-capturing, or **New capture** to re-scan the site.
3. Switch to **Screenshots** to verify individual captured figures before handover.
4. Scroll through the **PDF print preview** — pages, Table of Contents numbers, running headers, and figures match the exported PDF. Click any chapter in Contents to jump straight to that page.

![Figure 5.1 — PDF-matched guidebook preview](images/05-guidebook-preview.png)

*Figure 5.1 — Guidebook review, regenerate, and PDF download controls*

## 6. Quick Troubleshooting & Escalation

| Situation | First Action | Escalate To |
| --- | --- | --- |
| Cannot sign in or lost password | Use **Reset password** with your saved recovery key | **Administrator** (to reset recovery key) |
| Capture failed on WordPress login | Verify `/wp-admin` URL, disable login CAPTCHA/2FA temporarily, retry | **Administrator** or Client IT |
| Status shows **Needs review** (partial) | Open **Screenshots** to see which figure is missing, then run **New capture** | **Developer** (if repeated timeout) |
| Wording needs a refresh, screens look fine | Click **Regenerate** (takes ~5–15 seconds, no browser crawl) | **Developer** (if AI generation fails) |
| PDF download errors or times out | Wait 30 seconds and click **Download PDF** again | **Developer** |

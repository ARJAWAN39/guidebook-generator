# Deploying the guidebook scanner on Render

The repository contains a free-testing Render Blueprint (`render.yaml`). Render
uses it to create the web application, PostgreSQL database, and Redis queue
together. The web container runs both Next.js and the Playwright worker. You
only need to create the screenshot bucket and paste five values during
deployment.

R2 encrypts stored objects automatically. The Blueprint disables the
AWS-specific server-side-encryption request header because R2 does not support
that header on `PutObject` requests.

## Before deploying: create a Cloudflare R2 bucket

1. Sign in to Cloudflare and open **R2 Object Storage**.
2. Select **Create bucket**, enter `guidebook-evidence`, and create it.
3. Open **Manage R2 API Tokens** and create an API token with **Object Read &
   Write** permission. Restrict it to the `guidebook-evidence` bucket.
4. Keep the results page open. It contains the access-key ID, secret access key,
   account ID, and S3 endpoint. The secret is displayed only once.

## Deploy the Blueprint

1. Push this repository, including `render.yaml`, to GitHub.
2. In Render, select **New +** and then **Blueprint**.
3. Connect the `guidebook-generator` repository.
4. Render detects `render.yaml`. During the initial setup, enter:

   | Render variable | Value |
   | --- | --- |
   | `S3_ENDPOINT` | The R2 S3 endpoint, such as `https://ACCOUNT_ID.r2.cloudflarestorage.com` |
   | `S3_PUBLIC_ENDPOINT` | The same R2 S3 endpoint |
   | `S3_BUCKET` | `guidebook-evidence` |
   | `S3_ACCESS_KEY_ID` | The access-key ID from the R2 token page |
   | `S3_SECRET_ACCESS_KEY` | The secret access key from the R2 token page |

5. Confirm the resources and start the deployment. The Blueprint creates all
   database, Redis, and encryption values automatically.

All three Render resources use free instance types. This mode is intended only
for an initial functional test:

- Render can sleep the web container after 15 minutes without incoming traffic.
- The free PostgreSQL database expires after 30 days.
- Next.js and Chromium share 512 MB RAM, so browser concurrency is limited to
  one and large WordPress sites can run out of memory.

For reliable full-site scans, change back to a dedicated paid background worker
after the test succeeds.

## Check the deployed application

1. Wait until `guidebook-gen-web` shows **Live**.
2. Open `guidebook-gen-web` and select its `onrender.com` URL.
3. In the web-service logs, confirm both Next.js and this message appear:

   ```text
   WordPress evidence worker listening on wordpress-evidence-scans.
   ```

4. In the website, enter the HTTPS URL and credentials for a temporary
   WordPress account, then start a scan.

Use an account that can see the required WordPress admin menus. Standard
username/password login is supported. MFA, CAPTCHA, SSO, and interactive login
challenges must be disabled for the temporary test account.

## What to check when a scan fails

- **The web service will not deploy:** open its Render logs and check for a
  Docker build error.
- **The scan stays queued:** confirm the worker startup message appears in the
  web-service logs, then manually restart the web service if it does not.
- **Authentication is blocked:** verify the WordPress login URL and temporary
  account, and disable MFA/CAPTCHA for that account.
- **Screenshots fail:** confirm the R2 bucket name, endpoint, token permissions,
  access-key ID, and secret.

# 📘 AI Guidebook Generator — Project Summary & Progress Log

This document provides a comprehensive record of all architectural updates, feature implementations, bug fixes, and deployment milestones completed so far.

---

## 🚀 Executive Summary

The **AI Guidebook Generator** is an automated end-to-end platform that inspects live WordPress websites, generates a structured exploration plan, navigates the admin portal via headless browser automation, captures high-resolution screenshots with visual annotations, and synthesizes a comprehensive 10–20+ page client-ready operations manual.

---

## 🛠️ Key Milestones & Accomplishments

### 1. Visual Annotation Engine Upgrades
* **Pixel-Perfect Viewport Alignment**:
  - Eliminated vertical and horizontal scroll offset drift by implementing `position: fixed` bounding overlays calculated directly from `getBoundingClientRect()`.
  - Added auto-scroll logic to automatically center targeted UI controls in the browser viewport before screenshot capture.
* **Broad Container Filtering**:
  - Filtered out large full-screen wrappers (e.g., `#wpbody-content`, `#wpwrap`, `main`, and elements covering >85% of the viewport) to ensure red boxes tightly wrap only specific buttons, form inputs, tables, and dropdowns.
* **Informative & Descriptive Callout Badges**:
  - Replaced ambiguous letters `(a)`, `(b)`, `(c)` with descriptive numbered badges (e.g., `① Add New Record`, `② Search & Filter`, `③ Records Table`, `④ Save Menu Button`).
* **Fixed Browser Evaluation Runtime Bug**:
  - Flattened Playwright `page.evaluate()` DOM functions to eliminate compiler-generated helper symbols (`__name(...)`), resolving the `ReferenceError: __name is not defined` error that previously halted screenshot capture.

---

### 2. Comprehensive 15–25 Step Automation Planner (`lib/ai/planner.ts`)
* Upgraded deterministic and LLM planning pipelines to generate full 15–25 step automation workflows covering:
  1. **Frontend Architecture**: Public website overview, hero CTA, and footer.
  2. **System Access & Security**: WordPress admin login gateway.
  3. **Dashboard Overview**: Admin toolbar and navigation sidebar.
  4. **Media Asset Management**: Library grid search and drag-and-drop file upload.
  5. **Standard Pages**: All pages directory and page document editor.
  6. **Elementor Theme Builder**: Site-wide headers, footers, and archive layouts.
  7. **Custom Post Types**: Products/Catalog listing, creation form, ACF custom fields, and brand taxonomy categories.
  8. **News & Announcements**: Post management and publication scheduling.
  9. **Header Navigation**: Menu hierarchy and dropdown management.
  10. **Customer Inquiries**: Inbound form submissions and CSV export.
  11. **Form Configuration**: Email routing and field settings.
  12. **SEO Optimization**: Focus keyphrase, meta descriptions, and social share previews.
  13. **Publishing Workflow**: LiteSpeed / WP Rocket cache purge and Incognito verification.

---

### 3. Master Guidebook Synthesis (`lib/ai/synthesizer.ts`)
* **100% Figure Integration Guarantee**:
  - Implemented dynamic figure tracking (`Figure 1` through `Figure 16+`) to guarantee that every executed screenshot is embedded in the guidebook.
* **14-Chapter Master Operations Manual (~4,000+ words)**:
  - **Do-Not-Touch Red List Matrix**: Highlighting restricted areas (Plugins, Permalinks, Child Themes, ACF keys, Direct Database Access).
  - **8 Golden Safe Editing Rules**: Best practices for content managers.
  - **Image Dimensions & Format Matrix**: Exact pixel dimensions, aspect ratios, and file size limits for banners, logos, and thumbnails.
  - **Aligned Step Instructions**: Text instructions directly reference numbered callouts `(①)`, `(②)`, `(③)`, and `(④)`.

---

### 4. Resilient Worker Pipeline & LLM Safeguards (`lib/ai/provider.ts`, `lib/scans/run-scan.ts`)
* **Request Timeout Guards**: Added `AbortSignal.timeout(20_000)` to upstream LLM API calls, preventing worker stalls when remote AI services are slow or overloaded.
* **Real-time Step Progress Logging**: Added clear stdout progress indicators (`[Step X/Y] Title -> Captured screenshot`) in the BullMQ worker for real-time observability.
* **Self-Contained Deterministic Fallback**: Guarantees instant, flawless generation of 16+ step manuals even during network or upstream API disruptions.

---

## 🏗️ Technical Architecture & Infrastructure

| Component | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend & API** | Next.js 16 (App Router), React, Tailwind CSS | Web dashboard, real-time progress monitor, guidebook viewer |
| **Browser Automation** | Playwright (Chromium) | Headless WordPress login, navigation, DOM inspection, screenshot capture |
| **Queue & Worker** | BullMQ & Redis 7 | Distributed job execution, asynchronous scan processing |
| **Database** | PostgreSQL 17 | Scans, step executions, link graph, and security findings |
| **Storage** | MinIO / S3 Object Store | High-resolution screenshots and generated export documents |
| **Deployment** | Docker Compose on VPS (`111.90.147.90:3000`) | Production containerized stack |

---

## 📊 Verification & Test Status

- **Unit Tests**: 25/25 test suites passing (`vitest run`).
- **Type Checking & Next.js Build**: Successfully compiled with zero TypeScript or Turbopack errors.
- **Production VPS Validation**: Successfully completed end-to-end scans with 16/16 annotated screenshots captured, signed, and embedded.

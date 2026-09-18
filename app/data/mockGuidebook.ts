export interface GuidebookData {
  title: string;
  url: string;
  timestamp: string;
  stepsCount: number;
  readTimeMinutes: number;
  markdown: string;
}

export const MOCK_GUIDEBOOKS: Record<string, GuidebookData> = {
  default: {
    title: "Interactive Operations & Navigation Guidebook",
    url: "https://linear.app",
    timestamp: "August 2026",
    stepsCount: 8,
    readTimeMinutes: 4,
    markdown: `# 🚀 Interactive Workspaces & Issue Tracking Guidebook

Welcome to your automated AI-generated interactive guidebook! This visual walkthrough breaks down key user interface workflows, hidden power shortcuts, and essential feature operations.

> **💡 Key Takeaway:** This guidebook was created automatically by scanning the DOM and analyzing visual workflows using **Gemini 2.5 Multi-modal Vision**.

---

## 📋 Table of Contents
1. [Overview & Layout Structure](#1-overview--layout-structure)
2. [Step 1: Creating Your First Project & Cycle](#step-1-creating-your-first-project--cycle)
3. [Step 2: Command Palette & Power Navigation](#step-2-command-palette--power-navigation)
4. [Step 3: Keyboard Shortcuts Matrix](#step-3-keyboard-shortcuts-matrix)
5. [Step 4: Managing Automated Workflows](#step-4-managing-automated-workflows)

---

## 1. Overview & Layout Structure

The target application features a tri-column modern interface:
- **Left Navigation Bar:** Workspace switcher, Active Inbox, My Issues, Projects, and Views.
- **Center Canvas:** Dynamic Kanban boards / List views with real-time optimistic state updates.
- **Right Context Drawer:** Detailed issue metadata, assignee, priority labelers, and Git branch links.

\`\`\`bash
# Architecture Overview
[Sidebar Navigation]  --->  [Issue List View]  <--->  [Context Drawer / Detail]
\`\`\`

---

## Step 1: Creating Your First Project & Cycle

Follow these step-by-step instructions to create and organize your sprint cycle:

### 1.1 Initiate New Issue / Project
1. Press the prominent **\`+\`** button in the top header or hit key <kbd>C</kbd>.
2. Select target workspace team (e.g., \`Engineering\` or \`Design System\`).
3. Set the priority rating:

| Priority | Shortcut | Visual Indicator | SLA Target |
| :--- | :--- | :--- | :--- |
| **Urgent** | <kbd>P1</kbd> | 🔴 Flame Red | 2 Hours |
| **High** | <kbd>P2</kbd> | 🟠 Amber | 24 Hours |
| **Normal** | <kbd>P3</kbd> | 🔵 Tech Blue | 3 Days |
| **Low** | <kbd>P4</kbd> | ⚪ Slate Gray | Next Sprint |

---

## Step 2: Command Palette & Power Navigation

Navigate anywhere in milliseconds using the built-in AI Command Bar.

\`\`\`typescript
// Simulated API Request for Quick Actions
const executeQuickAction = async (command: string) => {
  const result = await fetch('/api/v1/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: command, mode: 'power_user' })
  });
  return await result.json();
};
\`\`\`

> **📌 Pro Tip:** You can invoke the global command palette at any time by pressing <kbd>Cmd</kbd> + <kbd>K</kbd> or <kbd>Ctrl</kbd> + <kbd>K</kbd>.

---

## Step 3: Keyboard Shortcuts Matrix

Boost productivity with these essential hotkeys:

- <kbd>C</kbd> - Create new issue
- <kbd>O</kbd> - Open issue detail view
- <kbd>Shift</kbd> + <kbd>A</kbd> - Assign to current user
- <kbd>L</kbd> - Add or modify labels
- <kbd>G</kbd> then <kbd>I</kbd> - Go to Inbox

---

## Step 4: Managing Automated Workflows

### 4.1 GitHub / GitLab Integration
When you create a feature branch named \`eng-104-fix-auth\`, commits are automatically linked:

\`\`\`git
git checkout -b eng-104-fix-auth
git commit -m "fix(auth): resolve JWT expiration token popup [closes ENG-104]"
git push origin eng-104-fix-auth
\`\`\`

> **⚠️ Warning:** Always make sure your branch name starts with your assigned team identifier to ensure automated status updates trigger properly.

---

### 🎉 Summary & Next Steps
You're now ready to navigate and execute workflows like a power user! Share this interactive guidebook with your team or export it as Markdown / PDF.
`
  }
};

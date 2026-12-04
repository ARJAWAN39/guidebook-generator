import { describe, expect, it } from "vitest";
import { applyHiddenChapters, parseGuidebookChapters } from "./chapter-visibility";

const SAMPLE_GUIDE = `# Website Manual

## Contents
- [1. Welcome](#1-welcome)
- [2. Editing Text](#2-editing-text)
- [3. Products & Orders](#3-products-orders)

## 1. Welcome
Intro paragraph.

### 1.1 Sign In
Open wp-admin.

![Figure 1.1 — Sign In](/api/scans/s1/screens/login.png)

## 2. Editing Text
Update headlines and copy.

### 2.1 Edit Headline
Click any heading.

![Figure 2.1 — Edit Headline](/api/scans/s1/screens/text.png)

### 2.2 Save Changes
Click Publish.

![Figure 2.2 — Save Changes](/api/scans/s1/screens/save.png)

## 3. Products & Orders
Manage store items.

### 3.1 All Products
Click Add new product.

![Figure 3.1 — All Products](/api/scans/s1/screens/products.png)
`;

describe("chapter visibility filtering and renumbering", () => {
  it("parses chapters with stable slugs, step counts, and figure counts", () => {
    const chapters = parseGuidebookChapters(SAMPLE_GUIDE);
    expect(chapters).toEqual([
      { key: "welcome", number: 1, title: "Welcome", stepCount: 1, figureCount: 1 },
      { key: "editing-text", number: 2, title: "Editing Text", stepCount: 2, figureCount: 2 },
      { key: "products-orders", number: 3, title: "Products & Orders", stepCount: 1, figureCount: 1 },
    ]);
  });

  it("hides selected chapters and cleanly renumbers headings and figures", () => {
    const filtered = applyHiddenChapters(SAMPLE_GUIDE, ["editing-text"]);
    expect(filtered).toContain("## 1. Welcome");
    expect(filtered).toContain("### 1.1 Sign In");
    expect(filtered).toContain("Figure 1.1 — Sign In");
    expect(filtered).not.toContain("Editing Text");
    expect(filtered).toContain("## 2. Products & Orders");
    expect(filtered).toContain("### 2.1 All Products");
    expect(filtered).toContain("Figure 2.1 — All Products");
  });

  it("returns original markdown unchanged when hidden list is empty or would hide every chapter", () => {
    expect(applyHiddenChapters(SAMPLE_GUIDE, [])).toBe(SAMPLE_GUIDE);
    expect(applyHiddenChapters(SAMPLE_GUIDE, ["welcome", "editing-text", "products-orders"])).toBe(SAMPLE_GUIDE);
  });
});

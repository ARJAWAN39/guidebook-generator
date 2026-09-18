import { describe, expect, it } from "vitest";
import { discoveryAdminSeeds } from "./wordpress-discovery";

describe("discoveryAdminSeeds", () => {
  it("includes core screens and REST-discovered custom post types without duplicates", () => {
    const seeds = discoveryAdminSeeds("https://example.com/site/wp-admin/", [
      { slug: "post", name: "Posts" },
      { slug: "product", name: "Products" },
      { slug: "motorcycle", name: "Motorcycles" },
      { slug: "motorcycle", name: "Motorcycles" },
    ]);

    expect(seeds).toContain("https://example.com/site/wp-admin/edit.php");
    expect(seeds).toContain("https://example.com/site/wp-admin/edit.php?post_type=product");
    expect(seeds).toContain("https://example.com/site/wp-admin/edit.php?post_type=motorcycle");
    expect(new Set(seeds).size).toBe(seeds.length);
  });
});

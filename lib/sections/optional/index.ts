import type { SectionModule } from "../types";
import { ecommerceSection } from "./ecommerce";
import { formsSection } from "./forms";
import { siteToolsSection } from "./site-tools";

/**
 * Optional, capability-gated modules.
 *
 * They are appended after the core chapters, and only the ones whose
 * capability the site actually has are included. A module that cannot be
 * captured is dropped from the book instead of failing the guide.
 */
export const OPTIONAL_GUIDE_SECTIONS: SectionModule[] = [ecommerceSection, formsSection, siteToolsSection];

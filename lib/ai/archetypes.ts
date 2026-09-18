/**
 * Website Archetype Classifier & Domain Blueprint Definitions
 * Standardizes guidebook structure across diverse client websites.
 */

export type WebsiteArchetype =
  | "ecommerce"
  | "corporate"
  | "saas_erp"
  | "catalog_niche"
  | "media_blog";

export interface ArchetypeBlueprint {
  archetype: WebsiteArchetype;
  label: string;
  description: string;
  recommendedImageDimensions: Array<{
    area: string;
    recommendedSize: string;
    aspectRatio: string;
    notes: string;
  }>;
  coreWorkflows: Array<{
    title: string;
    description: string;
    targetAdminPath: string;
    primarySelectors: string[];
    actionSteps: string[];
  }>;
  safetyRules: string[];
  troubleshootingTips: string[];
}

export function detectWebsiteArchetype(
  components: string[],
  postTypes: string[],
  menus: Array<{ title: string; url: string }>
): WebsiteArchetype {
  const compStr = (components || []).join(" ").toLowerCase();
  const ptStr = (postTypes || []).join(" ").toLowerCase();
  const menuStr = (menus || []).map((m) => m.title).join(" ").toLowerCase();

  // 1. E-Commerce Check
  if (
    compStr.includes("woocommerce") ||
    ptStr.includes("product") ||
    menuStr.includes("products") ||
    menuStr.includes("shop")
  ) {
    return "ecommerce";
  }

  // 2. SaaS & ERP Check
  if (
    compStr.includes("erp") ||
    compStr.includes("saas") ||
    ptStr.includes("module") ||
    ptStr.includes("feature") ||
    menuStr.includes("solutions") ||
    menuStr.includes("modules") ||
    menuStr.includes("pricing")
  ) {
    return "saas_erp";
  }

  // 3. Catalog / Specialist CPT Check
  if (
    compStr.includes("acf") ||
    compStr.includes("advanced custom fields") ||
    ptStr.includes("motorcycle") ||
    ptStr.includes("discus") ||
    ptStr.includes("fish") ||
    ptStr.includes("vehicle") ||
    ptStr.includes("portfolio")
  ) {
    return "catalog_niche";
  }

  // 4. Media & Publication Check
  if (
    ptStr.includes("news") ||
    ptStr.includes("article") ||
    menuStr.includes("blog") ||
    menuStr.includes("news") ||
    menuStr.includes("editorial")
  ) {
    return "media_blog";
  }

  // 5. Default: Corporate & B2B Services
  return "corporate";
}

export const ARCHETYPE_BLUEPRINTS: Record<WebsiteArchetype, ArchetypeBlueprint> = {
  ecommerce: {
    archetype: "ecommerce",
    label: "E-Commerce & Online Retail",
    description: "WooCommerce-powered online store with simple & variable products, inventory, orders, and coupon management.",
    recommendedImageDimensions: [
      { area: "Product Main Image", recommendedSize: "1000 × 1000 px", aspectRatio: "1:1 Square", notes: "Use clean white or neutral background, compressed JPG/WebP < 250KB" },
      { area: "Product Gallery Images", recommendedSize: "1000 × 1000 px", aspectRatio: "1:1 Square", notes: "Consistent resolution across all angle shots" },
      { area: "Category Hero Banners", recommendedSize: "1920 × 450 px", aspectRatio: "16:4 Wide", notes: "Banner graphics with readable contrast text" },
      { area: "Promotional Homepage Carousel", recommendedSize: "1920 × 650 px", aspectRatio: "16:5.4 Wide", notes: "Keep key text in the center 1200px safe zone" }
    ],
    coreWorkflows: [
      {
        title: "Adding a Simple Product",
        description: "Create standard items with SKU, price, stock status, and single-item specs.",
        targetAdminPath: "post-new.php?post_type=product",
        primarySelectors: ["#title", "#content", "#_regular_price", "#_sku", "#postimagediv", "#publish"],
        actionSteps: [
          "Enter clear, customer-facing Product Name.",
          "Fill in detailed description in the primary editor.",
          "Set Regular Price (RM) and unique SKU in General tab.",
          "Set Main Product Image in the right-hand panel.",
          "Assign relevant Categories and click Publish/Update."
        ]
      },
      {
        title: "Managing Variable Products & Variations",
        description: "Configure multi-option items (colours, sizes) with individual images and pricing.",
        targetAdminPath: "edit.php?post_type=product",
        primarySelectors: ["#product-type", "#product_attributes", "#variable_product_options"],
        actionSteps: [
          "Change Product Type dropdown to 'Variable product'.",
          "Go to Attributes tab -> Select Color/Size -> Check 'Used for variations' -> Save Attributes.",
          "Go to Variations tab -> Generate Variations or Add Manually.",
          "Expand each variation to assign unique Variation Image, SKU, and Price.",
          "Click Save Changes and Update product."
        ]
      },
      {
        title: "Order Fulfillment & Status Updates",
        description: "Manage customer order progression from Processing to Completed.",
        targetAdminPath: "edit.php?post_type=shop_order",
        primarySelectors: ["#the-list", "#order_status", ".order_data_column"],
        actionSteps: [
          "Open WooCommerce -> Orders to view incoming orders.",
          "Click an order number to review shipping address and purchased items.",
          "After dispatching goods, change status from 'Processing' to 'Completed'.",
          "Add courier tracking number in Order Notes (Customer Note)."
        ]
      }
    ],
    safetyRules: [
      "NEVER change WooCommerce Payment Gateway or Webhook credentials.",
      "NEVER bulk delete orders or customers from the database.",
      "Always test product variation price changes in Preview before clicking Update.",
      "Ensure all variation attributes have assigned photos to avoid blank image displays on checkout."
    ],
    troubleshootingTips: [
      "Product price not showing: Verify that both Regular Price and Stock Status ('In stock') are set.",
      "Variation image not switching: Confirm that each variation in the Variations tab has its own thumbnail assigned.",
      "Order email not sending: Check WooCommerce -> Settings -> Emails to ensure recipient addresses are active."
    ]
  },

  corporate: {
    archetype: "corporate",
    label: "Corporate & B2B Services",
    description: "Business portal presenting services, company profile, careers, case studies, and corporate contact inquiries.",
    recommendedImageDimensions: [
      { area: "Homepage Hero Banner", recommendedSize: "1920 × 750 px", aspectRatio: "16:6.2 Wide", notes: "High contrast photography; keep subject on right for text overlay" },
      { area: "Service Cards / Icons", recommendedSize: "600 × 400 px", aspectRatio: "3:2 Standard", notes: "Uniform dimensions across all service cards" },
      { area: "Team & Leadership Portraits", recommendedSize: "800 × 1000 px", aspectRatio: "4:5 Portrait", notes: "Consistent professional headshots with matching backgrounds" },
      { area: "Client Logos / Trust Badges", recommendedSize: "400 × 200 px", aspectRatio: "2:1 Logo", notes: "Transparent PNG or SVG with greyscale styling" }
    ],
    coreWorkflows: [
      {
        title: "Editing Service Pages (Elementor / Visual Builder)",
        description: "Safely update service copywriting, key features, and client value propositions.",
        targetAdminPath: "edit.php?post_type=page",
        primarySelectors: ["#the-list", ".elementor-button", "#elementor-panel"],
        actionSteps: [
          "Open Pages -> All Pages -> Hover target service page -> 'Edit with Elementor'.",
          "Click directly on text elements to edit content in the left sidebar panel.",
          "Replace card icons/images by clicking the image widget and choosing from Media Library.",
          "Switch to Mobile Mode in bottom bar to verify responsiveness.",
          "Click green 'Update' button to make changes live."
        ]
      },
      {
        title: "Managing Careers & Job Vacancies",
        description: "Post new employment opportunities, requirements, and review submissions.",
        targetAdminPath: "edit.php?post_type=career",
        primarySelectors: ["#title", "#content", "#career_department", "#publish"],
        actionSteps: [
          "Open Careers -> Add New Vacancy.",
          "Enter Job Title, Department, and Employment Type (Full-time / Internship).",
          "Format Responsibilities and Requirements using bullet points.",
          "Set Closing Date or Application Form link.",
          "Publish vacancy and test the live application form link."
        ]
      },
      {
        title: "Managing Contact & Inquiry Leads (MetForm / WPForms)",
        description: "View and export corporate inquiry submissions and RFP leads.",
        targetAdminPath: "admin.php?page=metform-entries",
        primarySelectors: ["#the-list", ".export-csv-btn", ".entry-view"],
        actionSteps: [
          "Open MetForm -> Entries (or WPForms -> Entries).",
          "Filter by Form Name (e.g. 'General Contact' or 'Request a Quote').",
          "Click 'View' on recent rows to inspect sender name, company, email, and inquiry message.",
          "Click 'Export CSV' to download the leads spreadsheet for sales follow-up."
        ]
      }
    ],
    safetyRules: [
      "DO NOT modify Elementor Global Site Settings or Theme Builder Header/Footer templates without agency supervision.",
      "DO NOT delete existing form fields without checking whether email notifications depend on them.",
      "Never delete published core pages (Home, About, Contact, Privacy Policy)."
    ],
    troubleshootingTips: [
      "Form not sending email: Verify the recipient email address in MetForm/WPForms Notification settings.",
      "Page layout misaligned on mobile: Open Elementor -> Click responsive mode (Mobile) -> adjust padding/font size.",
      "Menu items missing: Open Appearance -> Menus -> verify the correct Menu Location is checked."
    ]
  },

  saas_erp: {
    archetype: "saas_erp",
    label: "SaaS & ERP Solution Portals",
    description: "Enterprise software portal showcasing modules, feature comparison matrices, whitepapers, and demo booking.",
    recommendedImageDimensions: [
      { area: "Software UI Mockup Hero", recommendedSize: "1600 × 1000 px", aspectRatio: "16:10 Screen", notes: "Clean UI screenshots with browser frame mockup" },
      { area: "Feature Module Thumbnails", recommendedSize: "800 × 600 px", aspectRatio: "4:3 Standard", notes: "Iconography and UI illustration assets" },
      { area: "Client Case Study Banners", recommendedSize: "1200 × 630 px", aspectRatio: "1.91:1 Social", notes: "Optimized for both website banners and LinkedIn sharing" }
    ],
    coreWorkflows: [
      {
        title: "Adding Software Solution Modules",
        description: "Publish dedicated breakdown pages for ERP/SaaS modules and capabilities.",
        targetAdminPath: "edit.php?post_type=solution",
        primarySelectors: ["#title", "#content", "#module_category", "#publish"],
        actionSteps: [
          "Open Solutions -> Add New.",
          "Enter Module Name and 2-sentence executive summary.",
          "Add feature matrix bullets and screenshots of the software dashboard.",
          "Assign to relevant Industry category and publish."
        ]
      },
      {
        title: "Updating Pricing Tier Matrices",
        description: "Maintain feature checklist, user seat allowances, and pricing callouts.",
        targetAdminPath: "edit.php?post_type=page",
        primarySelectors: [".pricing-table", ".price-val", ".btn-demo"],
        actionSteps: [
          "Open Pages -> Edit Pricing Page.",
          "Update monthly/annual tier pricing figures.",
          "Verify CTA button links redirect correctly to the Demo Booking / Signup form.",
          "Purge site cache and verify pricing table on desktop and mobile."
        ]
      }
    ],
    safetyRules: [
      "DO NOT alter third-party tracking scripts (Google Tag Manager, HubSpot, Hotjar) in Theme Settings.",
      "DO NOT break pricing matrix HTML layout by deleting column wrapper containers."
    ],
    troubleshootingTips: [
      "Demo booking calendar not loading: Verify external script embed URL in iframe settings.",
      "Pricing tables overlapping on tablets: Check column width breakpoints in page builder."
    ]
  },

  catalog_niche: {
    archetype: "catalog_niche",
    label: "Catalog & Specialist Products",
    description: "Showcase portal for vehicles, specimen catalogs, or custom post types with Advanced Custom Fields (ACF).",
    recommendedImageDimensions: [
      { area: "Item Main Showcase Photo", recommendedSize: "1200 × 800 px", aspectRatio: "3:2 Ratio", notes: "High quality photography with consistent lighting" },
      { area: "Detail & Spec Lightbox Gallery", recommendedSize: "1600 × 1066 px", aspectRatio: "3:2 Ratio", notes: "Close-up detail shots, compressed to < 350KB" },
      { area: "Spec Sheet / PDF Download Icon", recommendedSize: "400 × 400 px", aspectRatio: "1:1 Square", notes: "Brochure thumbnail" }
    ],
    coreWorkflows: [
      {
        title: "Creating & Updating Catalog Items (ACF Custom Fields)",
        description: "Manage structured custom fields (specs, engine, gallery, brochures) via ACF.",
        targetAdminPath: "edit.php",
        primarySelectors: ["#title", ".acf-field", ".acf-gallery", "#postimagediv", "#publish"],
        actionSteps: [
          "Open the Custom Item menu (e.g. Motorcycle, Discus, Machinery) -> Add New.",
          "Enter Item Model/Name and brief overview.",
          "Scroll to the custom ACF Meta Box below the main editor.",
          "Fill structured fields (e.g. Specifications, Dimensions, Color Options, PDF Brochure URL).",
          "Add multi-angle images to the Custom Gallery field.",
          "Set Featured Image and click Publish/Update."
        ]
      },
      {
        title: "Updating WhatsApp & Direct Inquiry Links",
        description: "Configure direct sales inquiry buttons and click-to-chat parameters.",
        targetAdminPath: "edit.php?post_type=page",
        primarySelectors: [".whatsapp-btn", ".inquiry-btn"],
        actionSteps: [
          "Verify the WhatsApp phone number in international format (+60123456789).",
          "Ensure pre-filled inquiry text includes item name dynamically.",
          "Test WhatsApp button on a live mobile device."
        ]
      }
    ],
    safetyRules: [
      "NEVER modify Custom Fields -> Field Groups in the left admin sidebar.",
      "Do not delete custom taxonomy terms assigned to multiple catalog records."
    ],
    troubleshootingTips: [
      "Specification fields not rendering on front-end: Ensure all required ACF fields are populated and not left as raw HTML.",
      "Gallery lightbox not opening: Check that image files do not contain spaces or special characters in filenames."
    ]
  },

  media_blog: {
    archetype: "media_blog",
    label: "Media, News & Blog Portal",
    description: "High-volume editorial publishing workflow with categories, tags, author credits, and SEO.",
    recommendedImageDimensions: [
      { area: "Article Featured Image", recommendedSize: "1200 × 630 px", aspectRatio: "1.91:1 Social", notes: "Standard OpenGraph resolution; displays on Facebook/LinkedIn feeds" },
      { area: "In-Article Body Images", recommendedSize: "800 × 500 px", aspectRatio: "16:10 Ratio", notes: "Centered with descriptive captions and Alt text" },
      { area: "Author Avatar", recommendedSize: "400 × 400 px", aspectRatio: "1:1 Square", notes: "Circular crop compatible" }
    ],
    coreWorkflows: [
      {
        title: "Publishing a New Blog Article",
        description: "Standard editorial publishing flow from draft to SEO optimization.",
        targetAdminPath: "post-new.php",
        primarySelectors: ["#title", "#content", "#postimagediv", "#categorydiv", "#publish"],
        actionSteps: [
          "Open Posts -> Add New.",
          "Enter engaging, keyword-rich Article Title.",
          "Structure body copy using H2 and H3 subheadings for readability.",
          "Set Featured Image (1200 × 630 px).",
          "Select primary Category and relevant Tags.",
          "Scroll to Yoast / RankMath box -> enter Meta Title and Meta Description.",
          "Click Publish (or set future date for Scheduled Publishing)."
        ]
      }
    ],
    safetyRules: [
      "Do not change Permalink structure in Settings -> Permalinks (causes 404 errors on all existing posts).",
      "Do not delete primary categories without reassigning existing posts."
    ],
    troubleshootingTips: [
      "Social media post preview shows wrong image: Clear Facebook/LinkedIn share cache using the Facebook Sharing Debugger.",
      "Article formatting looks broken: Ensure copied text from Word/Google Docs was pasted as plain text."
    ]
  }
};

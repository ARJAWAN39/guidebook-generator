# WordPress System Understanding: Fast Bikes

Last updated: 2026-08-21

This document captures what the AI should understand before generating annotations, explanations, or a professional guidebook for the Fast Bikes WordPress system.

It is not the final guidebook. It is the internal context layer that helps the AI understand the site structure, management areas, workflows, and evidence already collected.

## 1. Target System

Primary scanned WordPress admin URLs:

- `https://fastbikes.five.my/wp-admin/`
- `https://fastbikes.com.my/wp-admin/`

Public site observed:

- `https://fastbikes.five.my/`
- `https://fastbikes.com.my/`

Detected site title:

- `Dashboard ‹ Fast Bikes`
- Public title: `Fast Bikes - Honda Authored Dealer`

The system appears to be a WordPress website for a Honda motorcycle dealer with content pages, motorcycle/accessory listings, WooCommerce products, customer-facing shop pages, and Elementor-built pages.

## 2. Evidence Source

Evidence was collected from the VPS deployment at:

```text
http://111.90.147.90:3000/
```

VPS project path:

```text
/root/guidebook-gen
```

Running services:

- `guidebook-gen-web-1`
- `guidebook-gen-worker-1`
- `guidebook-gen-postgres-1`
- `guidebook-gen-redis-1`
- `guidebook-gen-minio-1`

Database evidence summary at time of inspection:

- 7 total scans
- 52 screenshots
- 9,763 links
- 60 inventory records
- 134 findings

Recent successful scan:

```text
48698c72-1230-4726-b2eb-5c0aac85c04c
status: completed
site: https://fastbikes.five.my/wp-admin/
detected components:
- Advanced Custom Fields
- Custom Post Type: accessory
- Elementor
- Gutenberg
- WooCommerce
- WordPress Core
```

Earlier broader scans also detected:

- Custom Post Type: attachment
- Custom Post Type: elementor_library
- Custom Post Type: htslider_slider
- Custom Post Type: accessory
- Custom Post Type: motorcycles
- Custom Post Type: shop_order
- Custom Post Type: shop_coupon
- Custom Post Type: aigpl_gallery

## 3. Main WordPress Components

The AI should understand that this is not a simple blog-only WordPress site. It includes several management layers:

1. WordPress Core
   - Dashboard
   - Posts
   - Pages
   - Media Library
   - Users
   - Comments
   - Themes
   - Menus
   - General Settings
   - Customizer
   - Plugins

2. Elementor
   - Many public pages are built with Elementor.
   - Page editing may require using Elementor rather than only Gutenberg.
   - Elementor templates are present through `elementor_library`.

3. Gutenberg
   - Standard WordPress block editor appears on several custom content creation screens.
   - Screens include Add Post, Add Page, Add Slider, Add Accessory, and Add Motors.

4. WooCommerce
   - Shop infrastructure exists.
   - Product management exists.
   - Cart, Checkout, My Account, Shop pages are present.
   - Orders and coupons are present.

5. Advanced Custom Fields
   - ACF is detected.
   - Some custom post types likely use custom fields.
   - The AI should avoid assuming every edit happens only in the main content editor.

6. Custom Post Types
   - `accessory`
   - `motorcycles`
   - `htslider_slider`
   - `aigpl_gallery`
   - `elementor_library`
   - WooCommerce `product`, `shop_order`, and `shop_coupon`

## 4. Captured Admin Areas

The scanner observed these major WordPress management areas:

- Dashboard
- Posts list
- Pages list
- Media Library
- Users
- Comments
- Themes
- General Settings
- About WordPress
- Get Involved
- Plugins
- Add Plugin
- Menus
- Customizer
- WooCommerce settings
- WooCommerce product list
- Add new product
- Add new order
- Add new coupon
- Add Post
- Add Page
- Add Elementor Template
- Add Slider
- Add Accessory
- Add Motors
- Add Album Gallery

The AI should treat each area as a separate possible guidebook chapter.

## 5. Public Pages and Site Content

Observed page inventory includes:

- Landing / Home
- About us
- Models
- Accessories
- Honda Accessories
- Book test ride
- Brochure
- Careers
- Contact
- FB Wingers
- Insurance
- Privacy Policy
- Terms and Conditions
- Shop
- Cart
- Checkout
- My account
- Refund and Returns Policy, currently draft

Most business pages are Elementor pages. The final guidebook should explain that normal page text, images, and layout may need to be managed through Elementor.

WooCommerce system pages exist:

- Shop
- Cart
- Checkout
- My account

These should be explained separately from normal content pages because they are tied to WooCommerce behavior.

## 6. Product Inventory

Observed WooCommerce products include motorcycle accessories and helmets.

Examples:

- Arai Concept-XE
- Arai RX-7X
- GIVI Black Engine Guard for Africa Twin Adventures Sports
- GIVI Black Metal Rack for Original Top Case for Africa Twin Adventures Sports
- GIVI Engine Guard for CB650 R
- GIVI Hand Protector Extensions for Africa Twin
- GIVI Tool Box Installation Kit for X-ADV 750
- Quad Lock Motorcycle USB Charger
- Quad Lock Motorcycle Vibration Dampener
- Quad Lock Waterproof Wireless Charging Head

The AI should understand that product management is a major client workflow. A non-technical guidebook should explain:

- where to find products
- how to edit product title
- how to edit description
- how to update price
- how to update product image/gallery
- how to manage stock if enabled
- how to assign product categories/tags
- how to preview the product
- what not to change without checking the developer

## 7. Custom Business Workflows

The system likely has these business-specific workflows:

1. Motorcycle model management
   - Custom post type: `motorcycles`
   - Used for bike model pages/listings.
   - May use Gutenberg and/or ACF fields.

2. Accessory management
   - Custom post type: `accessory`
   - Separate from WooCommerce products in some places.
   - Also has a public Accessories page.

3. Shop product management
   - WooCommerce `product`
   - Used for sellable products or catalog items.

4. Test ride booking page
   - Public page: `/testride/`
   - The guidebook should explain how to edit page content, but form handling requires further discovery.

5. Brochure page
   - Public page: `/brochure/`
   - May contain downloadable assets or embedded forms.

6. Contact page
   - Public page: `/contact/`
   - The guidebook should eventually explain how to update contact details and forms.

7. Slider management
   - Custom post type: `htslider_slider`
   - Likely controls homepage or promotional sliders.

8. Album Gallery
   - Custom post type: `aigpl_gallery`
   - Likely controls gallery sections.

9. Elementor template management
   - Custom post type: `elementor_library`
   - Should be treated as an advanced/designer-only area.

## 8. Screen Categories Already Captured

Observed screen categories:

- `admin_screen`
- `content_editor`
- `content_list`
- `plugin_screen`
- `appearance`
- `comments_list`
- `media_library`
- `public_page`
- `settings`
- `users_list`
- `dashboard`

Observed adapters:

- `elementor`
- `gutenberg`
- `woocommerce`
- `wordpress-core`
- `public`

This means the guidebook generator should not use one generic explanation for all screenshots. It should choose explanations based on screen type and adapter.

Recommended AI interpretation:

- `dashboard`: overview and navigation orientation
- `content_list`: list, search, filter, edit, view, duplicate if plugin exists
- `content_editor`: create/edit workflow, title/content/media/publish panel
- `media_library`: upload, search, edit alt text, replace files where supported
- `users_list`: user management and role caution
- `comments_list`: review, approve, spam/trash caution
- `appearance`: theme/customizer/menu management
- `settings`: global configuration caution
- `plugin_screen`: plugin settings and plugin safety
- `public_page`: show what visitors see

## 9. Safety Model For AI and Automation

The scanner must stay read-only unless a future phase explicitly enables safe write workflows.

Current automation intentionally blocks:

- publish
- update
- save
- delete
- trash
- upload
- checkout/payment actions
- logout
- unsafe POST/PUT/PATCH/DELETE
- unapproved WordPress AJAX POST requests

Current link classification counts show the safety layer is active:

- admin safe navigation: 6,772
- admin safe editor open: 514
- admin blocked mutation: 1,171
- external navigation: 884
- external blocked mutation: 144
- public blocked auth/logout-like links: 47
- non-HTTP links: 8

The AI must not recommend automated destructive actions during evidence collection. It can explain how a user would perform actions manually in the final guidebook, but the crawler itself should not perform those actions.

## 10. Findings Observed

Finding types:

- `blocked_request`
- `console_error`
- `rest_api_unavailable`

Counts observed:

- 79 blocked requests
- 78 console errors
- 2 REST API unavailable findings

Interpretation:

- Blocked requests are expected because the crawler prevents risky WordPress actions.
- Console errors mostly came from blocked browser resources and are not automatically critical.
- REST API unavailable means the scanner continued using admin DOM discovery instead of public REST discovery.

The final guidebook should not expose low-level scanner warnings unless they affect the client’s ability to manage the website.

## 11. What The AI Must Understand Before Writing

Before generating the client guidebook, the AI should build a structured mental model:

1. This is a WordPress + Elementor + WooCommerce site.
2. The client will likely manage pages, products, accessories, motorcycles, media, menus, forms, and basic settings.
3. Elementor pages should be explained differently from Gutenberg screens.
4. WooCommerce product/order/coupon workflows should be separate from regular pages.
5. Custom post types are business-specific and should be translated into client language:
   - `motorcycles` means motorcycle model entries
   - `accessory` means accessories or accessory listings
   - `htslider_slider` means sliders/promotional banners
   - `aigpl_gallery` means galleries/albums
6. Settings, users, plugins, themes, and templates are advanced areas.
7. The guidebook should be written for non-technical users.
8. Each guidebook section should include:
   - what the screen is for
   - when the client should use it
   - step-by-step instructions
   - fields/buttons to pay attention to
   - warnings about risky actions
   - screenshot reference

## 12. Proposed Guidebook Chapter Structure

Recommended final guidebook outline:

1. Introduction
   - What the website is
   - How to log in
   - How to use the WordPress dashboard safely

2. Dashboard Overview
   - Admin menu
   - Top toolbar
   - Common buttons

3. Managing Pages
   - View all pages
   - Edit Elementor pages
   - Edit Gutenberg pages
   - Preview changes
   - Avoid changing system pages without care

4. Managing Homepage and Key Business Pages
   - Landing/Home
   - About us
   - Models
   - Accessories
   - Book test ride
   - Brochure
   - Contact
   - Insurance
   - Careers

5. Managing Motorcycle Models
   - Find motorcycle entries
   - Add/edit motorcycle model
   - Update images/specifications
   - Preview listing

6. Managing Accessories
   - Accessory custom post type
   - WooCommerce products vs accessory listings
   - Update accessory information

7. Managing WooCommerce Products
   - Product list
   - Add product
   - Edit product details
   - Product images
   - Categories
   - Pricing and stock

8. Managing Orders and Coupons
   - View orders
   - Add order only when needed
   - Create/edit coupons

9. Managing Media Library
   - Upload images
   - Replace/select images
   - Alt text best practices
   - File naming

10. Managing Menus
   - Navigation menu
   - Add/remove menu items
   - Reorder menu

11. Managing Sliders and Galleries
   - Slider entries
   - Album gallery entries
   - Where they appear

12. Users and Roles
   - Add/edit users
   - Role caution
   - Password/security notes

13. Comments
   - Review comments
   - Approve/spam/trash

14. Settings, Plugins, Themes
   - What these areas are
   - What client should avoid changing
   - When to contact developer

15. Accessibility and Content Quality
   - Add image alt text
   - Use clear headings
   - Keep readable contrast
   - Avoid vague button text

16. Troubleshooting
   - Page content not updating
   - Product not showing
   - Image not appearing
   - Menu not updating
   - Contact developer checklist

## 13. Gaps Before Final Guidebook Generation

The AI still needs more evidence before writing a complete guidebook:

1. More full-page screenshots for each workflow.
2. Screenshot annotations with red boxes/arrows.
3. Screen target extraction connected to explanation text.
4. Better deduplication of repeated screens.
5. More detailed discovery of:
   - forms
   - test ride booking
   - contact form plugin
   - motorcycle fields
   - accessory fields
   - product categories
   - menu structure
6. Optional WCAG/accessibility scan results.
7. A stable export format: PDF, DOCX, or HTML.

## 14. Next Engineering Step

Before moving to final AI guidebook writing, implement a dedicated “system understanding” generation step:

1. Query scan tables.
2. Group screens by workflow.
3. Group inventory by content type.
4. Detect business concepts from URLs, titles, post types, and plugins.
5. Produce a JSON/Markdown system map.
6. Use that system map as context for later annotation and tutorial generation.

Suggested output object:

```json
{
  "site": {
    "name": "Fast Bikes",
    "type": "Honda motorcycle dealer WordPress site",
    "publicBaseUrl": "https://fastbikes.five.my/"
  },
  "components": [
    "WordPress Core",
    "Elementor",
    "WooCommerce",
    "Advanced Custom Fields",
    "Gutenberg"
  ],
  "businessWorkflows": [
    "Pages",
    "Motorcycle models",
    "Accessories",
    "WooCommerce products",
    "Orders",
    "Coupons",
    "Media",
    "Menus",
    "Sliders",
    "Galleries",
    "Users"
  ],
  "riskAreas": [
    "Settings",
    "Plugins",
    "Themes",
    "Users",
    "WooCommerce checkout/system pages"
  ]
}
```

## 15. Current Conclusion

The AI has enough evidence to understand the broad structure of the Fast Bikes WordPress system:

- It is a WordPress business website.
- It uses Elementor heavily for pages.
- It uses WooCommerce for products/shop infrastructure.
- It has custom business content types for motorcycles, accessories, sliders, and galleries.
- It has standard WordPress admin areas for pages, media, menus, users, comments, plugins, themes, and settings.

The AI should now move from generic WordPress knowledge to site-specific understanding before generating user-facing tutorial text.


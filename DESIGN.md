# Guidebook interface system

## Direction

Guidebook is an operational product, not a marketing template. The interface uses a warm paper frame, white working sheets, dark ink, hairline rules, and Shinjiru red only for primary actions or meaningful state. Screens should feel calm, precise, and printable.

## Foundations

- Background: `#f3f1ec`
- Surface: `#ffffff`
- Ink: `#171717`
- Muted ink: `#66615a`
- Rule: `#dedad3`
- Accent: `#c90019`
- Success: `#227652`
- Warning surfaces use pale amber; failures use pale red.
- Use the product sans family already loaded by the app. Headings use tight tracking and sentence case.
- Minimum body/helper size is 12px; interactive labels should normally be 13px or larger.

## Layout

- The authenticated app is a warm frame containing white sheets.
- Main sheets use a 16px radius; controls use 7–8px. Avoid nested rounded cards where a rule or row is sufficient.
- Desktop forms use aligned label and control columns. At 800px and below, collapse to one vertical flow with no horizontal scrolling.
- Result screens retain a stable header and tab rail; tab content starts at the same position.
- Guidebook content is editorial and may be long, but app controls remain above it and visually separate.

## Components

- Primary button: dark ink by default; Shinjiru red on hover or when the action is explicitly brand-critical.
- Secondary button: white, hairline border, dark label.
- Status: compact text badge with pale semantic background. Never use emoji for state.
- Dialog: white sheet on a neutral dimmer, one focus ring, accessible secondary text.
- Tables and workflow lists: hairline row divisions, no dark/glass cards.
- Empty/error states: concise recovery copy, a clear primary action, and product identity.

## Avoid

- Glassmorphism, gradients, glows, excessive shadows, thick side accents, pill-shaped generic controls, decorative emoji, neon blue/purple, and equal visual weight for every action.
- Inline one-off colors. Add or reuse a system class instead.

## Accessibility and motion

- Preserve visible keyboard focus, minimum 44px touch targets, semantic button labels, and sufficient contrast.
- Motion should explain entry or state change, stay subtle, and fully respect `prefers-reduced-motion`.

# EduPro Homepage / Landing Page Update

This update changes **only the public, pre-login homepage**.

## What changed
- Replaced the split static login screen with a full vertical, scrollable marketing website.
- Added a sticky navbar with: Features, For Institutions, Pricing, Why EduPro, Contact, and Sign in.
- The Sign in navigation button scrolls to the existing login form.
- Added a product hero area and lightweight dashboard preview illustration.
- Added detailed feature, institution type, benefits, pricing, free-trial, sign-in, and contact sections.
- Added the existing EduPro pricing:
  - Starter: up to 100 students — ₹599/month, ₹3,299 half-yearly, ₹5,999 yearly (₹799/month regular price shown crossed out)
  - Growth: up to 200 students — ₹899/month, ₹4,999 half-yearly, ₹8,999 yearly (₹1,199/month regular price shown crossed out)
  - Pro: up to 400 students — ₹1,399/month, ₹7,799 half-yearly, ₹13,999 yearly (₹1,799/month regular price shown crossed out)
- Added 14-day free trial messaging.
- Added EduPro contact details: app.edupro@gmail.com and WhatsApp 7653010627.
- Added responsive mobile/tablet layouts and dark-mode styling for the public homepage.

## Important
The authenticated application is intentionally unchanged. No post-login routes, modules, API calls, state, permissions, forms, workflows, dashboard logic, sidebar behavior, or data handling were modified in this homepage pass.

## Build
Install dependencies and run the standard project build:

```bash
npm ci
npm run build
```

## Navbar + page scrolling refinement
- Public landing page now uses normal document-style vertical scrolling instead of behaving like a viewport-bound login screen.
- Navbar is a proper sticky website header with a centered max-width container.
- Desktop navigation: Features, For Institutions, Pricing, Resources, Contact.
- Dark/light toggle now lives inside the navbar instead of floating above the page.
- Sign in remains a prominent navbar action and scrolls to the existing login section.
- Mobile/tablet navigation keeps the logo, theme control and Sign in action cleanly accessible.
- No authenticated/post-login component, workflow, route or business logic was changed.

# EduPro Homepage Final Fix

This update is intentionally limited to the public pre-login homepage.

## Fixed
- The homepage now scrolls with the browser/document itself instead of relying on an internal fixed-height login container.
- Added a browser-level scroll safety rule for the public page, including mouse wheel, trackpad, touch, and keyboard scrolling.
- Sticky navbar remains at the top without becoming a separate scroll container.
- Added responsive mobile navbar menu behavior in the source.

## Visual polish
- Added subtle 3D depth to the dashboard preview.
- Added floating metric cards in the source homepage hero.
- Added floating orb decorations that also work in the prebuilt dist version.
- Added hover depth to feature, institution, and pricing cards.
- Added lightweight scroll-reveal transitions using IntersectionObserver.
- Added gentle CTA shimmer and hero motion.
- Honors `prefers-reduced-motion` for accessibility.

## Scope
No authenticated dashboard/module/API/workflow code was redesigned. Changes are isolated to the public homepage and its styling/animation behavior.

## Build note
The updated source is ready for a normal `npm ci && npm run build` in a network-enabled environment. The prebuilt `dist` CSS was also updated directly and given a new cache-busting filename so the scroll fix and homepage visual polish apply immediately when serving the included `dist` folder.

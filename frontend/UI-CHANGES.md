# EduPro UI refinement

This package keeps the existing application workflows, routes, data handling, forms, APIs and modules unchanged while refining the visual layer.

Included UI updates:
- Fixed the white Settings/Profile block in the sidebar; the bottom account area now matches the navy sidebar.
- Made the full sidebar mouse-wheel/trackpad scrollable.
- Added persistent Light/Dark mode using `localStorage` (`edupro-theme`) with controls in the app header/sidebar and the public login screen.
- Added the homepage brand line: **“Simpler operations. Brighter futures.”**
- Added richer pastel/teal/amber accents to cards and quick actions while preserving the existing layout.
- Added dark-mode styling for pages, cards, tables, forms, modals, search, notifications, reports and the login/public screen.
- Updated browser theme color/title to EduPro branding.

The prebuilt `dist` styling was also updated, with a small runtime enhancement in `dist/index.html` so the theme toggle/sidebar fix/tagline are available even before the project is rebuilt.

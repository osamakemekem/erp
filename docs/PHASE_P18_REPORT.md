# P18 mobile field sales

The full `pnpm verify` gate passed with 41 migrations in each ERP schema, six Jest tests, three ETA fixture tests, 11 builds, 18 browser tests, 17 API tests and BullMQ readiness. Chromium verified the standalone manifest and service worker activation.

The dedicated Field Sales app runs on port 3404 and supports Arabic and English. Representatives sign in with their Company account. A manager assigns a profile to a branch and stock location, and selects customers and price lists. A profile can also be configured to post invoices and cash collections under explicit permissions.

The targeted Playwright test covered representative sign-in at a mobile viewport, branch prices and stock, visit scheduling, location granted by the browser, stale price rejection, offline order capture and replay, approval, stock shipment, invoice posting, cash collection, the linked receipt, inventory and receivable balances, and performance totals. It checked that the representative could use the scoped workflow while general Sales and Treasury endpoints denied access.

The profile policy was corrected after PostgreSQL denied the newly inserted row in `INSERT … RETURNING`. A separate migration resolved the ambiguous catalog alias in order posting. Existing migration history and business records were preserved.

The app saves drafts from an open session and synchronizes them after reconnecting. A fresh sign-in requires a connection. Drafts rejected by the server remain available for review until the user retries or discards them. The manifest configures standalone installation for supporting browsers. [Field Sales API](api/REPRESENTATIVES.md) · [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps)

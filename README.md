# Restaurant Cost Command Center

Interactive MVP mockup for a restaurant cost dashboard.

## Open

```bash
python3 app.py
```

Then open:

```text
http://127.0.0.1:4173/index.html
```

## Included

- Live sales, purchase, labor, delivery, and prime cost dashboard
- Weekly and monthly views
- Manual purchase entry
- CSV invoice import for `date,vendor,category,amount`
- Delivery fee breakdown
- Target sliders and warning indicators
- Demo username/password screen
- Two-factor authentication demo using email or SMS code verification
- Supplier integration setup for Sysco, US Foods, PFG, GFS, Restaurant Depot, local vendors, specialty suppliers, and beverage distributors
- Viable supplier intake methods: direct or partner API, EDI, CSV/portal export, email invoice forwarding, PDF parsing, receipt photo, and manual entry
- MVP integration roadmap

Demo login:

```text
owner@demobistro.com
cost1234
```

The second-factor code appears on screen in the demo so the flow can be tested without a live email or SMS provider.

## Backend

The prototype now includes a Python backend with SQLite storage:

- PBKDF2 password hashing
- HTTP-only session cookies
- Email or SMS MFA challenge flow
- SQLite tables for users, sessions, MFA challenges, restaurants, purchases, sales, targets, and integrations
- Backend APIs for dashboard data, purchase entry, supplier setup, auth, and integration sync status

Local API server:

```bash
python3 app.py
```

Demo account:

```text
owner@demobistro.com
cost1234
```

For development, MFA codes are returned to the browser when `DEV_MFA_CODES=1`. For production, set `DEV_MFA_CODES=0` and configure SMTP or Twilio environment variables.

Environment variables are listed in `.env.example`.

## Production Integrations

The backend includes production integration slots for:

- Square
- Toast
- KitchenHub
- Sysco
- US Foods
- Performance Food Group

These require real credentials, OAuth approval, partner approval, EDI setup, or invoice feed setup before live sync can run. Supplier integrations should support multiple intake methods: approved API, EDI, CSV/portal export, email invoice forwarding, PDF parsing, receipt photo, and manual entry.

## Publish Online

This folder is ready for static hosting on Netlify, Vercel, or Cloudflare Pages.

Added deployment files:

- `netlify.toml`
- `vercel.json`
- `_headers`
- `_redirects`
- `LAUNCH_CHECKLIST.md`

For the fastest launch, use Netlify manual deploy and drag this whole folder into Netlify. Then connect your custom domain using the DNS records Netlify provides.

Static hosting is only appropriate for the mockup. The backend version needs an app host such as Render, Fly.io, Railway, Heroku, AWS, or a VPS, plus managed PostgreSQL for production.

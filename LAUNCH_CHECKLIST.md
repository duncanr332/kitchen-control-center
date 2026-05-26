# Launch Checklist

## Fastest Demo Launch: Netlify

1. Create a Netlify account.
2. Choose **Add new site**.
3. Choose **Deploy manually**.
4. Drag this project folder into Netlify.
5. Wait for the temporary Netlify URL.
6. Open the URL and test sign in, dashboard, purchases, imports, integrations, and account.

## Connect A Domain

1. Buy a domain from a registrar such as Cloudflare, Namecheap, GoDaddy, or Squarespace Domains.
2. In Netlify, go to **Domain management**.
3. Add the domain.
4. Copy the DNS records Netlify provides.
5. Paste those records into the domain registrar's DNS settings.
6. Wait for SSL to become active.

## DNS Records You May See

For root domain:

```text
A     @     Netlify-provided IP address
```

For www:

```text
CNAME www   your-site-name.netlify.app
```

Some hosts use different values. Use the records the host gives you.

## Vercel Option

1. Create a Vercel account.
2. Import this folder from a GitHub repository or upload it through the Vercel flow.
3. Use the default static deployment.
4. Add your domain in **Project Settings > Domains**.
5. Update DNS with Vercel's provided records.

## Cloudflare Pages Option

1. Create a Cloudflare account.
2. Create a Pages project.
3. Upload this folder or connect a GitHub repository.
4. Set build command to blank.
5. Set output directory to `/`.
6. Add a custom domain in Cloudflare Pages.

## Before Real Customers

- Move from SQLite to managed PostgreSQL.
- Set `DEV_MFA_CODES=0`.
- Configure SMTP for email MFA or Twilio for SMS MFA.
- Put secrets in the hosting provider's encrypted environment store.
- Add HTTPS-only secure cookies at the reverse proxy/app host.
- Add rate limits for login and MFA attempts.
- Add audit logs and granular role permissions.
- Move invoice uploads to private object storage.
- Replace scaffolded supplier integrations with approved API, EDI, email intake, or parser workflows.
- Add a privacy policy, terms, billing, support email, and monitoring.

## Backend Hosting

The backend version should run on an application host, not static-only hosting.

Good first options:

- Render web service
- Railway service
- Fly.io app
- Heroku dyno
- AWS Lightsail or ECS

Use the start command:

```bash
python3 app.py
```

Set:

```text
HOST=0.0.0.0
PORT=<provider supplied port>
```

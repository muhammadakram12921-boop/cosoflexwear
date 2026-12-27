# COSOFLEX WEAR

A responsive fashion storefront with a persistent SQLite catalog, customer accounts, Cash on Delivery checkout for Pakistan, PDF invoices, and a role-protected admin workspace.

## Run locally

Requirements: Node.js 20.19+ or 22.12+.

```sh
npm install
cp .env.example .env
```

Set `SESSION_SECRET` to a random value of at least 32 characters in `.env`. To create the first administrator, set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of at least 14 characters, then run:

```sh
npm run admin:create
npm run dev
```

The storefront runs at `http://localhost:5173`; the API listens on port 3001. Products, accounts, orders, uploaded images, and settings are stored in the ignored `data/` and `uploads/` directories.

## Email delivery

Order and password-reset emails are sent only when `RESEND_API_KEY` and `EMAIL_FROM` are configured. Set `ADMIN_NOTIFICATION_EMAIL` to receive new-order alerts. Without a configured provider, the API reports the delivery state and logs that a message was not sent; it does not pretend an email was delivered.

## Production checklist

- Set `NODE_ENV=production`, `SESSION_SECRET`, `APP_ORIGIN`, and `TRUST_PROXY` to match the deployment.
- Serve behind HTTPS, configure a trusted reverse proxy, and restrict access to the SQLite data directory.
- Configure and verify the email sender domain with Resend.
- Back up the SQLite database and uploaded images using an encrypted, tested backup process.
- Configure a real courier account before presenting any courier integration as connected. COD is the only payment method implemented.
- Use a managed database and object storage with an appropriate backup/restore and monitoring plan before scaling beyond a single application host.

This project includes the core storefront, account, admin, COD-order, and invoice flows; it does not claim connected courier, online card payment, or email services until their credentials are configured.

# Public onboarding and email delivery

The public root sends an unauthenticated browser to /tanitim; the workspace root continues to verify the session and tenant. /yardim explains setup, verification, password reset and recovery. No payment or subscription is started by registration.

## Release configuration

- APP_URL must be the canonical public HTTPS origin (without a path or query).
- RESEND_API_KEY must be provided by the operator and stored only in the hosting environment.
- EMAIL_FROM must be an address on a domain verified by the email provider. A Resend onboarding sandbox sender cannot deliver to arbitrary customers. Do not enable public signup using the sandbox sender.
- On Vercel, configure the environment actually used by the public alias and redeploy after changes. A ready build alone does not prove email delivery.

When global configuration is missing, registration and link requests stop before changing the database. Verified existing accounts continue to work. An already-created account with pending verification can request another link once email delivery works. Successful activation requires both the email link and the original registration password, and atomically consumes all outstanding links for the account. Resending preserves previous unexpired links in case delivery fails. Per-email, trusted Vercel client and aggregate hourly limits bound abuse. For transient provider errors the response remains account-neutral; inspect server-side delivery events without logging addresses, passwords, or tokens.

## Acceptance

1. Open the public alias while signed out. Verify the introduction, help, links and mobile layout.
2. Verify the registration page reports unavailable service when email configuration is missing. Check an existing verified account still works.
3. After a real verified sender is configured, use an expressly authorized test mailbox. Register one disposable business, receive the message, enter the registration password on the verification page and activate the account, sign in and select the correct store. Confirm an already-used link and its sibling links cannot activate again.
4. Test resend and password reset with the same mailbox. Confirm another store cannot view the new business's records.
5. Do not use real customer records or publish credentials in logs, issues or screenshots.

Isolated PostgreSQL integration uses a mocked email transport. Browser tests use non-deliverable fixture credentials and a disposable database. They verify token consumption, login and routing, not live provider delivery.

# Barangay Mercedes Resident Portal

## Run locally

1. Install [Node.js 20 or newer](https://nodejs.org/) if it is not already installed.
2. In this folder, run `npm install` once.
3. Run `npm run dev`. Vite opens the app in your default browser (normally
   <http://localhost:3000>).

For local resident database access, set `BMS_RESIDENT_DATABASE_URL` in
`.env.local` or `.env`; the server falls back to Neon `DATABASE_URL` when the
resident-specific variable is absent. `.env.local` takes precedence over
`.env`, while environment variables already set by the shell take precedence
over both. The same Neon database is used on the new hostname when it is
configured on the same Vercel project.

In VS Code, you can instead select **Run and Debug** → **Launch Barangay
Mercedes Portal** (or press F5). It starts the Vite server and opens the app
in Chrome.

Self-service resident registration requires a 6-digit code sent to the
provided email address before the account can be created. Codes expire after
10 minutes, allow up to five verification attempts, and are limited to five
requests per email per hour with a 60-second resend cooldown. After registration,
the portal sends a separate account confirmation through EmailJS. Staff-created
resident entries do not require resident email verification. Staff approval of a
resident document or business-permit request also sends an email to the address
on the resident's account. If delivery fails, the approval remains saved and
staff are shown the delivery error.

Self-service registration requires an official ID photo showing the applicant's
name and a selfie holding the same original ID beside the applicant's face.
Applicants should include the side showing their address when it is separate.
The server performs text recognition only; it does not compare faces. If OCR
cannot confirm the address, the registration may still be submitted for staff
review, and staff must verify residency and inspect the ID and selfie before
approval. When text recognition cannot read the original upload or misses the
address or entered ID number, it retries with a temporary grayscale,
contrast-enhanced, sharpened copy; the original photos remain unchanged for
staff review. The ID photos and selfie are retained in the resident database
for authenticated staff to review. New self-service accounts remain pending
and cannot sign in until staff approves them. Staff can approve or reject the
registration; either decision deletes the submitted review images. Applicants
must consent to staff review. Text recognition does not verify that an ID is
authentic. An ID number is optional, and a back photo can be added when the
address is printed there. Staff-created resident entries are exempt from the
review workflow.

To enable delivery, create an EmailJS email service and a template, then copy
`.env.example` to `.env.local` and set `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`,
`EMAILJS_PUBLIC_KEY`, and `EMAILJS_PRIVATE_KEY` from your EmailJS account. In
the template, set **To Email** to `{{to_email}}`, **Subject** to `{{subject}}`,
and the HTML body to `{{{message_html}}}`. Configure the sender in the
EmailJS template/service and verify it with your email provider. The server
sends registration verification codes, registration confirmations, and
request-approval messages through this template. The private key is used only
by the server and must never be added to browser code. Restart the dev server
after changing `.env`; if the post-registration confirmation cannot be sent,
the sign-in screen reports it.

The app must be served over HTTP; opening `index.html` directly as a `file://`
URL will not work because browser modules, IndexedDB, and the service worker
require a local web server.

## Browser support

The production build targets Chrome/Edge 111+, Firefox 121+, and Safari 16.2+.
Use the current or previous stable release of these browsers for the supported
experience. The minimum versions cover the JavaScript and CSS features used by
the portal; older browsers are not supported.

Resident registration accounts are written to the connected Postgres database
through server-side API functions. Passwords are stored as salted hashes, not
plain text. Resident document requests, business permit endorsements, blotter/incident
reports, youth registry applications, and announcements are stored in Neon and
are available across devices. Staff dashboards refresh resident submissions
every few seconds while open. Residents receive persistent in-app notifications
when staff changes the status or details of their requests or incident reports;
clicking one opens the resident's My Requests history. New certificate requests
also show a resident-facing submission confirmation that opens the same history.
Signed-in sessions are restored from the secure
server cookie after a page refresh or browser restart, and the last permitted
dashboard tab is reopened automatically.
Staff sessions are verified server-side; the browser's IndexedDB is only a
local cache. Staff can edit applicant details from eligible clearance requests;
changes to linked resident accounts are saved to Neon and synchronized to their
requests. The portal does not include sample resident accounts or requests.
Staff can permanently delete a registered resident account from Neon; this
revokes all of the resident's active sessions so they can no longer sign in.
Submitted requests and incidents are retained as administrative history.
On the first load after the resident-data reset, legacy resident profiles,
requests, claims, youth entries, appointments, votes, and feedback are cleared
from that browser's cache. Older browser-only requests and announcements are
not migrated.
After the reset, new budget votes and relief-distribution claims remain
specific to the browser profile and device.
Staff scan the resident's Digital QR ID from their profile for relief claims;
the embedded resident ID is used to record the resident's name. Camera scan,
image upload, and manual ID entry are available.

Set `BMS_STAFF_PASSWORD` to a strong private value in `.env` and in the
Vercel project's Environment Variables before the first database connection;
it initializes the built-in staff accounts with that password. Staff password
changes are stored as salted hashes in Neon and can be made from the portal's
Change Password form. Do not use the example placeholder or reuse the previous
demo password for a public beta.

## Production preview

Run `npm run build` to create the production bundle in `dist/`. Run `npm start`
to serve the production bundle and its email API together on port 4173 (or the
port specified by `PORT`). `npm run preview` is also available for a local
static preview; it does not replace a production server deployment.

## Deploy to Vercel

The project is configured for Vercel's free `vercel.app` domain. Sign in to
Vercel, import this project (or run `npx vercel` from this folder), and deploy.
Vercel assigns the project's `*.vercel.app` address after the first deployment.
Registration notifications are recorded with resident accounts and can be
retried by staff if email delivery fails.

Before resident registration works in production, install the Neon integration
from the Vercel Marketplace, create/connect a database, and connect it to this
Vercel project. The integration provides the `DATABASE_URL` environment
variable. The resident API prefers `BMS_RESIDENT_DATABASE_URL` when set and
otherwise uses `DATABASE_URL`. To override the Neon integration for Production
without changing Preview, add `BMS_RESIDENT_DATABASE_URL` to the Production
environment and redeploy. Registration and sign-in return an explicit error
until a valid connection is available.

To send registration verification, registration received, resident account
approval, and request-approval emails in production, add `EMAILJS_SERVICE_ID`,
`EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, and `EMAILJS_PRIVATE_KEY` under
the Vercel project's **Settings → Environment Variables**, then redeploy. Make
sure the sender configured in the EmailJS template/service is verified with
your email provider. Never upload `.env`; it contains private credentials and
is excluded from source control. For rejected requests, check the Vercel
function logs for EmailJS's sanitized response; a 403 can indicate a provider
restriction as well as invalid credentials. If logs report `Gmail_API: Invalid
grant`, reconnect or reauthorize the Gmail account used by the EmailJS service,
then retry the email.

#   B a r a n g a y - G o v e r n a n c e - E c o s y s t e m  
 #   B a r a n g a y - G o v e r n a n c e - E c o s y s t e m  
 #   B a r a n g a y - G o v e r n a n c e - E c o s y s t e m  
 #   B a r a n g a y - G o v e r n a n c e - E c o s y s t e m  
 #   B a r a n g a y - G o v e r n a n c e - E c o s y s t e m  
 #   B a r a n g a y - G o v e r n a n c e - E c o s y s t e m  
 
# Gather

A responsive Philippines-focused stay marketplace. Visitors can browse without an account; an account is required to send a booking request. The search page supports destination/date/guest search, category and price/rating filters, sorting, and a map, with a responsive category sidebar. The starter inventory includes at least 25 named Philippine properties and indicative PHP prices.

## Run it

On Windows, open PowerShell in this folder and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

Then visit [http://localhost:4173](http://localhost:4173). Stop the local server with Ctrl+C. Use the local server for the full map and account flows; browsers restrict some features when opening `index.html` directly.

## Test it

With the local server running, open [http://localhost:4173/tests.html](http://localhost:4173/tests.html). The page runs focused browser-native checks for stay lengths, minimum stays, guest capacity, overlapping reservations, cancellation, booking validation, local assistant recommendations and listing drafts, EmailJS notifications, and the local Philippines border asset.

## Public-site safety

The site and repository remain public; these safeguards do not make them private or hacker-proof. Supabase publishable keys, EmailJS service/template/public identifiers, and public project URLs are browser-facing configuration; never add a Supabase service-role key, database password, EmailJS private key, Groq API key, or account credential to source files.

Restrict EmailJS to the public Gather origin, keep Supabase Row Level Security enabled, and use separate server-side secrets for the AI provider. Do not publish real guest, host, payment, password, or administrator account details. Use the `.gitignore` rules before adding environment or credential files.

The public page sends `noindex, nofollow` to discourage search engines from listing it. This is not access control: anyone with the URL can still open the site. Keep credentials and private account information out of public content, and use hosting or authentication controls if the site itself must be restricted.

## Booking requests and email notifications

The disclaimer appears once per browser session and explains that listings, rates, and availability may be inaccurate. Submitting a request saves it in Gather; the listing host can accept or decline it, and accepted dates are marked unavailable in Gather. Hotel room requests hold their selected inventory while pending; cancelling an eligible future request releases those rooms. This does not verify a real property reservation: guests and hosts should contact the property directly to confirm dates, price, and terms. Legacy non-hotel requests do not block availability until accepted. The GCash step is a presentation-only simulation; Gather does not process payments or refunds and does not claim property affiliation.

EmailJS can send guest booking vouchers from the browser. Create a guest voucher template using `{{guest_name}}`, `{{booking_reference}}`, `{{property_name}}`, `{{property_address}}`, `{{room_name}}`, `{{check_in}}`, `{{check_out}}`, `{{guests_count}}`, `{{payment_method}}`, and `{{total_price}}`; set its **To Email** to `{{guest_email}}`. Optional variables include `{{guest_phone}}`, `{{payment_reference}}`, `{{special_requests}}`, and `{{event_type}}`. Set `serviceId`, `guestTemplateId`, and `publicKey` in `email-config.js`; an optional `cancellationTemplateId` can be used for a guest cancellation template. `NEXT_PUBLIC_EMAILJS_*` and `VITE_EMAILJS_*` names are supported when a build tool supplies those environment values, but this repository is served as static files and does not load `.env` files itself. All EmailJS browser identifiers are public. Restrict allowed origins in EmailJS to your deployed site; never place an EmailJS private key or email-account password in this project.

For production host alerts and status emails, the existing JWT-protected `send-booking-email` Supabase Edge Function uses Resend so host account emails are looked up server-side rather than exposed to the public browser. Its `RESEND_API_KEY` and `BOOKING_EMAIL_FROM` secrets are set in Supabase; the function also needs the email-event table created by `supabase-schema.sql`. Sample properties have no host email, so they skip host alerts. Until configured, booking requests are saved to Supabase and the app reports email failures; an email is not a property confirmation.

## Configure shared accounts and bookings

Gather uses Supabase Auth, a shared Postgres database, and Supabase Storage for accounts, listings, reservations, favorites, date availability, and host-uploaded property photos.

1. In the Supabase dashboard for the Gather project, open **SQL Editor**, create a query, paste the contents of `supabase-schema.sql`, and run it. This creates the existing Gather tables, starter stays, row-level security policies, the public `listing-photos` bucket with host-only uploads, and server-side booking functions.
2. Run `supabase/schema.sql` after the root schema. It adds the hotel properties, room inventory, availability and booking RPCs, guest wishlists/reviews, and the public `property-images` bucket. This is additive; it does not replace the original Gather stays workflow. When applying the updated booking form to an existing project, rerun both scripts in this order to install the phone, payment-preference, and promo-discount fields used by core stays.
3. In **Authentication → URL Configuration**, set the site URL to `https://dodushki.github.io/gather-booking-system/` and add that URL to the allowed redirect URLs. Add `http://localhost:4173/` too for local development. The confirmation link redirects to the current Gather page URL.
4. Keep the Project URL and publishable key in `supabase-config.js`. A publishable key is intended for browser use; never put a Supabase secret/service-role key or database password in the website.
5. Open the live site and create a new account. If email confirmation is enabled in Supabase, verify the message first, then sign in. Old browser-only accounts and data are not migrated automatically.
6. Visitors may browse without signing in. Guests must create or sign in to a regular account before sending a request. Anonymous sign-in is not required for the visitor booking flow.

### Hotel, resort, and room bookings

The static vanilla-JavaScript app includes shareable search links (`city`, `checkIn`, `checkOut`, and guest counts), sticky search controls, Leaflet/OpenStreetMap map markers in a destination-centered split Map view, date-specific inventory badges, optional free-cancellation and original-price labels, review score breakdowns, optimistic Supabase wishlists, printable vouchers, and a four-item recently viewed strip stored in local browser storage. Home cards use shared review and capacity details, while the `PINAS10` promo can be copied directly from the Discover page. Hotel checkout recalculates `PINAS10` and `STAYCATION500` live, passes the final amount to the voucher email, and previews rewards at one demo point per ₱100; points are only a preview and are not an account balance or stored loyalty program.

Hotel property details now include a five-photo gallery/lightbox, room tiers with date-specific inventory, PHP estimates, amenities, house rules, and a location pin. Only published, verified reviews are shown; the interface does not invent guest testimonials. My Trips supports reference lookup for the signed-in guest’s own bookings and print-ready Gather vouchers. The account menu links to trips, saved stays, and profile settings; profile changes use an authenticated, user-scoped database function. Gather Admin combines property and room inventory with booking status/search controls and KPI summaries. Apply both SQL scripts above before using the profile update or date-specific room availability functions.

The eight seeded hotel/resort entries and their Unsplash photos, addresses, prices, room counts, and descriptions are explicitly sample/demo content, not verified hotel inventory. They have no real host account and cannot deliver a host alert. A saved request is not a real reservation. Payment choices and e-wallet references are presentation metadata only; no money is collected or transferred. Before accepting real bookings, replace sample entries with authorized property data and add a real payment provider, cancellation/refund policy, and operational host contact process. The optional VAT line is an estimate, not tax advice or a tax invoice.

The web project has no TypeScript compiler or bundler; new modules follow the existing browser JavaScript architecture. Do not copy `.env` values into a public build and assume they are secret: all browser-side identifiers are visible to visitors.

### Provision a site administrator

There is no shared `admin` / `admin` login. Create a normal account for the person who will administer Gather, verify its email if confirmation is enabled, and sign in once so its profile exists. In Supabase **Authentication → Users**, copy that account's user ID. In **SQL Editor**, run the following with that UUID substituted:

```sql
update public.profiles
set role = 'admin'
where id = 'PASTE-THE-ACCOUNT-UUID-HERE';

select id, name, email, role
from public.profiles
where id = 'PASTE-THE-ACCOUNT-UUID-HERE';
```

Confirm the query returns exactly that account with the `admin` role. The admin dashboard then provides access to all listings and booking records, with controls to edit listing and booking details. To revoke access, change that profile's role back to `guest` or `host`. Signup only creates guest or host profiles; clients cannot promote themselves. Keep SQL Editor access and the administrator account credentials private.

Row-level security limits profile access to its owner (or a trusted Gather administrator), listing changes to the listing's host (or an administrator), and reservation access to the guest and listing host (or an administrator). Booking creation, date-conflict checks, cancellation, listing removal, and administrator booking edits run through restricted database functions. Public users can read only confirmed reservation date ranges needed to show availability; guest contact details are not public. Do not disable RLS or add permissive public policies.

The schema also enables the `bookings` table in Supabase Realtime when the `supabase_realtime` publication exists. Signed-in guests, hosts, and admins receive live booking changes while the site is open; this is not a push notification when the browser is closed.

### Configure guest booking emails

Guest request and decision emails are sent by the JWT-protected `send-booking-email` Supabase Edge Function using Resend. The database records delivery attempts privately so successful events are not sent twice. To enable them:

1. Verify a sender address or domain with Resend.
2. In the Supabase project’s **Edge Function secrets**, set `RESEND_API_KEY` and `BOOKING_EMAIL_FROM` to the Resend API key and verified sender address.
3. From a terminal with the Supabase CLI installed and the project linked, run `supabase functions deploy send-booking-email`.

The app still saves booking requests and status changes if email is not configured, but it reports that the email could not be sent. Live in-app updates depend on the browser being open and connected. The demo GCash control is only a database status simulation; it never charges a wallet or transfers money.

## Gather booking assistant

Gather’s trip chat is available from the floating **Ask Gather** button on every page. It uses a hosted, streaming model to respond naturally, answer greetings, and help people discover Philippines stays. The current deployment uses Groq’s OpenAI-compatible chat API through a Supabase Edge Function. The provider and model are configurable; requests run on the provider’s servers, not your PC or your visitors’ devices. The website does not contain the provider API token.

To enable AI replies:

1. In Groq, create an API key and choose a currently available chat model.
2. In the Supabase project’s **Edge Function secrets**, set `GATHER_AI_BASE_URL` to `https://api.groq.com/openai/v1`, `GATHER_AI_API_KEY` to your Groq API key, and `GATHER_AI_MODEL` to the model you chose. Enter the key only in Supabase secrets; never paste it into chat or commit it to the repository.
3. From a terminal with the Supabase CLI installed, run `supabase login`, `supabase link --project-ref gcrxsoacrdzyksutwjga`, then `supabase functions deploy gather-chat`.

Groq’s quotas, model availability, and terms can change. Until the function and secrets are configured, Gather will explain that its AI is unavailable.

The function validates chat history, sends only the conversation and public listing details to the configured provider, and streams its response to the browser. Do not send passwords, payment information, or other sensitive details in chat. For booking assistance, the model can recommend only supplied listings; Gather checks current on-file availability, gathers dates and guests in chat, shows an estimated total, then requires sign-in and explicit confirmation before saving a pending request. A host can then accept or decline it in Gather; contact the property directly to verify the reservation. Listing preparation continues to use Gather’s guided draft flow and editable listing form.

## Host and administrator management

Hosts can manage their own listings and review requests associated with them. They can accept or decline pending requests, with live updates while their site is open. Guests can see the updated status and a clearly labelled demo-only payment step after acceptance. A trusted site administrator can manage all listings and edit booking details across Gather. Email updates require the Edge Function and Resend setup above. Hosts should contact guests and the property directly to verify dates, rates, and terms.

## Data and scope

Accounts, listings, uploaded property photos, booking requests, favorites, and accepted date ranges are stored in the shared Supabase project. Signed-in guests and hosts can filter results by Favorites. Hosts can attach JPG, PNG, or WebP listing photos up to 5 MB and pin an approximate public location on the Philippines map; search supports custom guest counts from 9 to 20. The starter property names refer to real-world properties, but displayed rates, capacities, coordinates, room details, property affiliations, and availability are not verified or live inventory. Some photos are representative destination images and may not depict the named property. Gather does not connect to hotel-price providers or process real payments. Requests are saved in Gather, not sent to properties; guests and hosts should contact properties directly. Prices use PHP; host acceptance in Gather is not a verified property reservation.

## Photo assets

Current listing, destination-card, and hero photos were supplied by the site owner. Their original sources and licenses were not provided; confirm permission before publishing. [`assets/stays/ATTRIBUTION.md`](assets/stays/ATTRIBUTION.md) retains source and license details for previously used Wikimedia Commons photos. Rerun `supabase-schema.sql` to add the new starter listings and update unowned starter records. The migration updates images only when their existing values still match the previous defaults, and leaves host-managed photos unchanged.

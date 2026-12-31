# GAIA 1.2 development checkpoint · 22 December 2026

> **30 December 2026** — The [audit summary](../audit/GAIA_V1.2_AUDIT_SUMMARY.md) and [story backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md) track the package based on `136027f` with local changes through IMP-54. Focused checks passed for 60 of 82 V1 implementation stories, with 22 open. The baseline and counts below describe the earlier checkpoint.

The product owner selected cash and PayPlus, universal dish sharing, and owner-configured service routes with Runners as default. These decisions supersede conflicting earlier planning notes.

## Service requests

Admin Settings saves restaurant-wide routes for 12 request kinds. The server assigns a destination when it creates the request. Existing requests retain the assignment. Requests without a known route go to Runners. Kitchen, Bar and Hostess use a scoped queue with complete and undo actions. Managers retain the floor overview. Cash collection and approvals use separate workflows. Routing is by standard station role. Individual custom stations and reassignment of existing requests are outside this checkpoint.

## PayPlus test connection

The only API origin in the adapter is restapidev.payplus.co.il. Use a dedicated test project and a sandbox merchant. Set PAYPLUS_MODE=sandbox, GAIA_ENVIRONMENT=test, PAYPLUS_RESTAURANT_ID and PAYPLUS_PAGE_UID on Functions. Set PAYPLUS_API_KEY and PAYPLUS_SECRET_KEY through Firebase secret configuration. Keep values out of source, client configuration, logs and chat. No production payments are enabled.

The guest reviews a server-priced reservation and follows a hosted page. The server checks the payment request via IPN FULL when the guest checks status or the scheduled job runs. Browser navigation cannot create a receipt. The Firestore transaction checks the account, request state and unique provider transaction before settlement. Sandbox receipts are marked simulated.

Tests used synthetic responses. The response mapping in payplus.js is provisional. Validate against redacted PayPlus sandbox responses for approval, decline, cancellation and timeout. Check single-use page settings and replay protection. A missing or ambiguous response leaves the reservation locked. An interrupted link creation can leave CREATING pending. Implement and test provider-confirmed expiry or cancellation, operator recovery, automatic failure notifications, return navigation and reconciliation before live rollout. Check the accounting report with real settlement fixtures before enabling a production adapter.

Provider references
- https://docs.payplus.co.il/en/payplus/latest/post-paymentpages-generatelink
- https://docs.payplus.co.il/en/payplus/latest/post-paymentpages-ipn-full

## Remaining acceptance

This is a development checkpoint. Test two phones and station tablets, manager recovery after table turnover, station outages, translated notes, custom routing, screen accessibility, voice, live push and end-of-day reconciliation. No deployment or merchant call was made.

## PayPlus webhook and approval numbers

The payplusWebhook HTTPS function in europe-west1 accepts signed JSON callbacks. New payment links pass refURL_callback using the deployed function URL derived from GCLOUD_PROJECT. PAYPLUS_WEBHOOK_URL overrides the URL for a custom HTTPS endpoint or an explicitly connected sandbox. For previously issued links configure the callback in PayPlus. Use a test project only. This implementation retains the sandbox gate.

The endpoint checks PayPlus user-agent and the base64 HMAC-SHA256 hash using PAYPLUS_SECRET_KEY. It accepts successful Charge events matching the stored account, page request UID, ILS amount and restaurant. Browser return is unnecessary. Reconciliation every five minutes is the fallback. No callback payload is logged or persisted by the handler.

Look up payplusReceipts/{transaction.uid} with authorized backend access. approvalNumber is an optional string, including leading zeros. paymentId links to payments/{paymentId}. Missing approval numbers can be filled by a later matching signed callback. Existing nonempty approval numbers are preserved. Never expose the receipt collection to guest clients.

Before onboarding, verify the deployed URL is reachable from the sandbox, signature headers and JSON match provider delivery, a closed browser still settles, and matching callbacks and the scheduled check create one receipt. Do not treat local tests as merchant acceptance.

- https://docs.payplus.co.il/reference/validate-requests-received-from-payplus
- https://docs.payplus.co.il/en/payplus/v1/get-yourdomain-yourendpoint

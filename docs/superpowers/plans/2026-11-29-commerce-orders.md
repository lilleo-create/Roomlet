# Phase 04.2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Implement task-by-task; do not start 04.3/04.4.

**Goal:** Real order requests, manual Studio orders, immutable conditions, physical inventory reservations and an auditable payment ledger.
**Architecture:** Extend existing orders/order_items. Orders retain the existing customer UUID (nullable for external clients), contact snapshots and stable IDs for future conversations. Production jobs keep their existing item links; scheduling and Telegram delivery are later phases. All writes are transactional RPCs; no browser service key.
**Tech Stack:** Existing Next.js, Supabase/PostgreSQL, React components, custom calendar.
**Spec:** https://github.com/lilleo-create/Roomlet/issues/6 and priority comment https://github.com/lilleo-create/Roomlet/issues/6#issuecomment-7247668111, plus approved graphite palette and four-role model.

## Global Constraints
- Canonical workspace Desktop/Frontend/Roomlet, feature/backend-studio; preserve unrelated local changes.
- Keep Auth, UUIDs, SMTP and accepted UI components. No commercial activation or production writes before stage acceptance.
- Graphite primary #151515, Canvas #F6F2EA, Surface #FCFAF6. Existing fonts, mobile 320–430 and desktop 1440.
- 24-hour reserve after staff confirmation; 24-hour prepayment default; 100% ready, 50% made/custom; packaging included.
- Checkout validates but does not promise stock/date: stock reservation is atomic at staff confirmation. No production minutes are reserved in 04.2.
- Courier price is unknown until agreed, never implicit zero. Product and delivery money remain separate.
- No real buyer test messages. Test accounts and local DB only. No fabricated external auth accounts.

## Review Focus
- Two confirmations compete for the last unit; exactly one succeeds; expired unpaid reservation is reclaimable.
- Retried checkout/payment/actions cannot duplicate orders or money; changed payload with same key fails.
- Maker sees only assigned orders with orders permission; no internal notes exposed to buyers.
- Partial/late payments never silently cancel or allocate unavailable inventory; no delivery before full payment.
- Existing linked-account transfer still moves orders through customer_id; new tables inherit order ownership, not duplicated identity.

## Tasks
- [x] Add failing PostgreSQL tests for checkout gate, price checks, owner access, stock competition, payment and immutable history.
- [x] Extend existing schema: order states/contact/assignment/conditions, item snapshots, reservation records, payment ledger and order events. Apply RLS, restricted RPCs, immutable historical entries.
- [x] Implement customer checkout and own-order reads, manual Studio orders, filters/detail/actions and payments using existing components.
- [x] Replace obsolete production-window requirement with optional desired date for real cart lines; keep legacy demo data readable.
- [x] Verify linked UUID preservation, last-unit race, idempotency, customer isolation, maker assignment and finance checks.
- [x] Run lint/typecheck/build, existing tests and browser flows; capture mobile/desktop. Review patch, then present stage for acceptance before production migration/deploy.

## Future integration contracts
Conversations reference stable order UUIDs and existing custom_request/order links, rather than copying orders or message histories. order_events provide canonical state changes for later outbox delivery, not an already-working notification promise. Conditions snapshots carry version and workshop timezone; future offers extend this version chain. Delivery method/payment purpose and production state are separate from order state. Exact consultation/pickup intervals and daily production allocations belong to 04.3 and share assigned_to/profile UUIDs.

## Verification — 2026-11-29
- 84 Node/PostgreSQL tests pass; lint, TypeScript and production builds pass.
- Existing browser suite: 37/38 pass. Known no-JavaScript login scenario remains blocked by the existing streamed loading boundary; Auth was not rewritten.
- New local browser flow passes: quantity 2, checkout, staff confirmation, manual receipt, private note, readiness, completion, customer isolation, and manual external order.
- Two concurrent HTTP confirmations: exactly one reserves all requested units; loser receives Stock unavailable. Test holds released afterwards.
- Screenshots: .roomlet-demo/phase042-screenshots, widths 320/360/390/430/768/1440; no horizontal overflow.
- Review fixes: recover ready orders after late payment, retire previously reserved inventory without breaking audit FKs, avoid duplicate totals, preserve exact order return URL.
- Local QA: stop demo, node tests/integration/commerce-fixture.mjs; npm run demo:dev; npm run test:e2e -- --config=playwright.commerce.config.ts; node tests/integration/commerce-http.mjs.
- Production Supabase untouched. Commercial release gate defaults false. No push/deploy before stage acceptance per priority Issue #6 comment.
- This phase intentionally has no production capacity reservation, buyer proposal-confirmation buttons, conversation transport or courier integration. Those remain in the next approved phases. Order lists currently show the 200 latest visible records.

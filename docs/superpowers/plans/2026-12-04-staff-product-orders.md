# Staff Product Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin "Order product for customer": staff place a shop order for an existing or new customer, with four payment options and a "handed over in person" mode.

**Architecture:** New `StaffProductOrdersService` in `apps/api/src/modules/shop-orders/` prices through the checkout's own `computeCartFromItems`, creates the order through `shopOrdersService.createFromDraft` (gateway `none`), and settles through `applyPaidEffects` + `settleOrderPaid`. Customer/payment/metadata helpers shared with staff report orders move to `modules/staff-orders/staff-order-core.ts`. Admin page `/shop-orders/new` mirrors `/reports/new`.

**Tech Stack:** Fastify, Prisma, zod/v3, vitest (API); Next.js (admin).

**Spec:** `docs/superpowers/specs/2026-12-04-staff-product-orders-design.md`

## Global Constraints

- No new dependencies. Strict TS, no `any` in new code.
- Every admin route: staff `authorize` + `preHandler: [checkPermission(...)]`; every state change → `adminService.logAction`; audit `details` never carry customer contact data.
- Error format `{ error: { code, message, requestId } }` (thrown `AppError` subclasses).
- Staff orders are INR only; no typed staff discount (coupon only); shared pricing engine (`priceCart`) unchanged.
- Order confirmation/status messages always sent (`notifyOrderStatus`); the only notify choice is payment-link SMS/e-mail.
- Metadata key stays `orders.metadata.staffOrder` so `bindPaymentLinkOrder` in `webhooks.routes.ts` works unchanged.
- Commit messages: Conventional Commits, no Claude attribution lines.

## Review Focus

- Staff product order must NOT appear in "Order report for customer" list → report `list()` filters `items: { some: { itemType: 'REPORT' } }` (test in Task 1).
- Payment link paid via webhook on a handed-over order → ShopOrder ends DELIVERED (test in Task 3 on `applyPaidEffects`).
- Address id of another customer → 404 `Address not found` (test in Task 4).
- Out-of-stock / unpublished product or unknown variant → 409 `CART_ITEM_UNAVAILABLE`, no order created (test in Task 4).
- Non-complimentary order whose total is ₹0 (e.g. 100% coupon) → 400 "choose Complimentary" and the created order is cancelled (test in Task 4).

---

### Task 1: Shared staff-order core

**Files:**
- Create: `apps/api/src/modules/staff-orders/staff-order-core.ts`
- Modify: `apps/api/src/modules/reports/staff-report-orders.service.ts` (import from core; delete moved code; `list()` adds `items: { some: { itemType: OrderItemType.REPORT } }`)
- Test: `apps/api/tests/unit/staff-order-core.test.ts`

**Interfaces — Produces (moved verbatim unless noted):**
- `MANUAL_PAYMENT_METHODS`, `ManualPaymentMethod`, `manualPaymentSchema`
- `newCustomerFields` (zod shape `{ userId?, name?, phone?, email? }`) and `customerRefine` message `'Give an existing customer (userId) or a new customer (name and phone)'`
- `StaffOrderMeta` (add optional `kind?: 'REPORT' | 'PRODUCT'`, `handedOver?: boolean`, `listTotalPaise?: number`), `StaffActor`, `staffMetaOf()`, `withStaffMeta()`
- `resolveStaffCustomer(input: { userId?: string; name?: string; phone?: string; email?: string }): Promise<{ user: { id; fullName; phoneNumber; email }; created: boolean }>`
- `staffDisplayName(adminId: string): Promise<string | null>`

- [ ] Step 1: Tests (prisma mocked as in `rbac-granting.test.ts`): `resolveStaffCustomer` returns existing user by id; throws `NotFoundError` for unknown id; creates OTP user with normalized phone and `role: 'USER'`, no `passwordHash`; throws `ConflictError` when phone or e-mail exists.
- [ ] Step 2: Run `npx vitest run tests/unit/staff-order-core.test.ts` → FAIL (module missing).
- [ ] Step 3: Create core; switch report service to it; add REPORT filter to `list()`.
- [ ] Step 4: Run test → PASS; `npx tsc --noEmit -p apps/api` → 0.
- [ ] Step 5: Commit `refactor(api): share staff order customer and payment helpers`.

### Task 2: Permission `orders:create`

**Files:** Modify `apps/api/src/modules/admin/admin.permissions.ts` (union + SUPER_ADMIN and ADMIN default lists, next to `reports:create`), `apps/api/src/modules/admin/rbac/permission.catalog.ts` (label "Create product orders for customers", group with orders).
- [ ] Step 1: Add; extend an existing permission-catalog test if one asserts the key list (run `grep -rl "reports:create" apps/api/tests`).
- [ ] Step 2: Run that test + tsc → PASS. Commit `feat(admin): add orders:create permission`.

### Task 3: Shop order support for staff orders

**Files:**
- Modify: `apps/api/src/modules/shop-orders/shop-orders.service.ts`
- Test: `apps/api/tests/unit/shop-orders-staff-support.test.ts` (follow the existing shop-orders unit test's mocks: `grep -rl "createFromDraft" apps/api/tests`)

**Interfaces — Produces:**
- `ShopOrderDraft.source: 'cart' | 'direct' | 'staff'`; `ShopOrderDraft.metadata?: Prisma.InputJsonValue`
- `createFromDraft(draft, options?: { gateway?: 'razorpay' | 'none' })`: with `'none'`: no gateway call, `razorpayOrderId = \`manual_${crypto.randomUUID()}\``, INR quote (`paidCurrency 'INR'`, `paidAmountMinor = totalPaise`, rate `'1.0000000000'`), `paymentMethod: SalePaymentMethod.MANUAL`, total `0` allowed; `metadata` written to the Order. Default behaviour unchanged.
- `applyPaidEffects`: when `staffMetaOf(order.metadata)?.handedOver` → ShopOrder status `DELIVERED` (and `fulfillmentFor(DELIVERED)`), else unchanged.
- `public cancelUnpaidByStaff(orderId: string, adminId: string): Promise<OrderWithShop>` → wraps private `cancel(orderId, \`admin:${adminId}\`, null)` but throws `ConflictError` if the order is paid.

- [ ] Step 1: Tests: gateway none → gateway port not called, `razorpayOrderId` starts `manual_`, zero total accepted; default path still refuses 0; handedOver paid → `DELIVERED`; not handed over physical → `PLACED`; `cancelUnpaidByStaff` on paid → ConflictError.
- [ ] Step 2: Run → FAIL. Step 3: implement. Step 4: run this test + `tests/unit` shop/commerce tests → PASS.
- [ ] Step 5: Commit `feat(shop-orders): staff order creation without gateway and handed-over delivery`.

### Task 4: StaffProductOrdersService

**Files:**
- Create: `apps/api/src/modules/shop-orders/staff-product-orders.service.ts`
- Test: `apps/api/tests/unit/staff-product-orders.test.ts`

**Interfaces:**
- Consumes: Task 1 core, Task 3 `createFromDraft(..., { gateway: 'none' })`, `cancelUnpaidByStaff`, `computeCartFromItems` (cart.service), `buildDraft`, `snapshotAddress`, `paymentService.createPaymentLink/cancelPaymentLink/resendPaymentLink`, `settleOrderPaid`, `fulfillmentService`, `shopOrdersService.notifyOrderStatus`.
- Produces:
  - `createStaffProductOrderSchema` (strict): customer fields (Task 1) + `items: [{ productId: uuid, variantId?: string, quantity: int 1..99 }]` (1..50) + `address?: { addressId: string } | { fullName, phoneNumber, addressLine1, addressLine2?, landmark?, city, state, postalCode, country?, countryCode? (2 letters, default 'IN') }` + `handedOver?: boolean` + `couponCode?` + `note?` (≤1000) + `payment` discriminated on `option` exactly as report orders (`PAYMENT_LINK {notifySms, notifyEmail, expiresInDays 1..30}`, `MANUAL {received}`, `PAY_LATER`, `COMPLIMENTARY`).
  - `staffProductQuoteSchema`: same minus `payment`/`note`, customer optional (coupon needs `userId`).
  - class `StaffProductOrdersService` methods: `quote(input)`, `create(input, actor) → { order: StaffProductOrderView; createdUser: boolean }`, `markPaid(orderId, { received, note? }, actor)`, `cancel(orderId, actor)`, `resendLink(orderId, 'sms'|'email')`, `list({ status?: 'WAITING'|'PAID'|'CANCELLED', page, pageSize })`, `get(orderId)`.
  - `StaffProductOrderView`: `{ id, createdAt, paidAt, status, shopStatus, amountPaise, shippingPaise, taxPaise, discountPaise, items: [{ title, variantLabel, quantity, totalPaise }], customer, handedOver, paymentOption, paymentLink, received, note, createdByName, invoiceNumber }`.
- Behaviour pinned by the spec:
  - Load products with `PRODUCT_INCLUDE`; build pseudo-cart items `{ id: String(i), productId, variantKey: variantId ?? '', quantity, product }`; price with `computeCartFromItems(prisma, { cartId: null, userId, couponCode, items }, { countryCode, shipping: handedOver ? { flatPaise: 0, freeFromPaise: null } : undefined })`. Any line `problem` → `AppError(409, 'CART_ITEM_UNAVAILABLE')`; coupon given but not applied → `AppError(409, 'COUPON_NO_LONGER_VALID')`.
  - Physical and not `handedOver` → address required; `{ addressId }` must belong to the customer (`NotFoundError('Address not found')`); new address → created on the customer (`isDefault` only if they have none).
  - Draft via `buildDraft({ source: 'staff', ... })`, `notes: 'Product order placed by staff (<option>)'`, metadata `{ staffOrder: { kind: 'PRODUCT', createdByAdminId, createdByName, paymentOption, note, handedOver, listTotalPaise } }`.
  - `COMPLIMENTARY`: draft `totalPaise`, `taxAddedPaise`, `shippingPaise` set to 0 and `couponDiscountPaise = itemsTotalPaise` (whole order free), `listTotalPaise` = priced total. Any other option with total 0 → cancel the order and throw `ValidationError('The order total is ₹0; choose Complimentary for a free order')`.
  - `PAYMENT_LINK`: as report orders (description = first item title + ` +N more` when more), failure → cancel order + `AppError(502, 'PAYMENT_LINK_FAILED')`.
  - `settle(orderId, received | null, actor)`: one transaction with `FOR UPDATE`; refuse non-PENDING/FAILED (`ConflictError`); order PAID/CAPTURED/`MANUAL`/paidAt; complimentary → invoice upsert `saleType ORDER`, `NOT_REQUIRED`; `fulfillmentService.createFulfillmentUnitsForOrder`; `shopOrdersService.applyPaidEffects(tx, orderId)`; `reconcileOrderFulfillment`; `settleOrderPaid(tx, orderId, {}, { customerName })`. After commit: `notifyOrderStatus(orderId)`.
  - `list` filters `metadata.staffOrder.createdByAdminId` not null AND `shopOrder: { isNot: null }`.

- [ ] Step 1: Tests (mock prisma/payment/settle like report-order flow; real `priceCart`): existing customer + MANUAL → order paid, `applyPaidEffects` and `notifyOrderStatus` called, received stored; new customer created; PAYMENT_LINK → link created with SMS/e-mail flags, order waits; link failure → order cancelled + 502; PAY_LATER waits; COMPLIMENTARY → amount 0, invoice NOT_REQUIRED, `listTotalPaise` kept; handedOver → no address needed, shipping 0; physical without address → ValidationError; foreign `addressId` → NotFound; out-of-stock → 409; ₹0 non-complimentary → ValidationError and order cancelled; India address + FREE product → shipping 0 in quote; markPaid on paid → Conflict; cancel cancels link.
- [ ] Step 2: Run → FAIL. Step 3: implement. Step 4: run → PASS; tsc 0.
- [ ] Step 5: Commit `feat(api): staff product orders service`.

### Task 5: Routes

**Files:**
- Create: `apps/api/src/modules/shop-orders/staff-product-orders.routes.ts`
- Modify: route registration where `staff-report-orders.routes` is registered (`grep -rn "staffReportOrdersRoutes" apps/api/src`)
- Test: `apps/api/tests/unit/staff-product-orders-routes.test.ts` (inject, mock service)

Routes (prefix as report orders' admin prefix, under `/admin/shop-orders/staff`), staff `authorize`:
`GET /` list `orders:read` · `GET /:orderId` `orders:read` · `POST /quote` `orders:create` · `POST /` `orders:create` · `POST /:orderId/mark-paid` · `POST /:orderId/cancel` · `POST /:orderId/resend-link` (body `{ medium: 'sms'|'email' }`) all `orders:create`.
Audit actions: `STAFF_PRODUCT_ORDER_CREATE`, `CUSTOMER_CREATE_FOR_PRODUCT_ORDER`, `STAFF_PRODUCT_ORDER_MARK_PAID`, `STAFF_PRODUCT_ORDER_CANCEL`, `STAFF_PRODUCT_ORDER_RESEND_LINK`; target `Order:<id>`.

- [ ] Step 1: Tests: 403 without `orders:create` on POST; 201 create calls service and logs both audits when `createdUser`; zod error → 400 error envelope.
- [ ] Step 2: FAIL → implement → PASS; full `npx vitest run tests/unit` green. Commit `feat(api): staff product order routes`.

### Task 6: Admin screens

**Files:**
- Create: `apps/admin/lib/api/staff-product-orders.ts` (typed client for Task 5 routes; reuse `MANUAL_PAYMENT_METHODS`, labels, `copyText`, `isWaiting` from `lib/api/report-orders.ts` by import, not copy)
- Create: `apps/admin/app/shop-orders/new/page.tsx` ("Order product for customer"; structure like `app/reports/new/page.tsx`; `RequirePermission perm="orders:create"`)
- Modify: `apps/admin/components/Sidebar.tsx` (Sales: `{ label: 'Order Product for Customer', href: '/shop-orders/new', perm: 'orders:create', icon: 'cart', keywords: 'manual order on behalf phone whatsapp' }`)
- Modify: `apps/admin/app/shop-orders/page.tsx` (button "Order product for customer" when `hasPermission('orders:create')`) and `apps/admin/app/shop-orders/[orderId]/page.tsx` ("Placed by staff" panel: who, option, note, received, link + copy; Mark paid / Cancel / Resend link for waiting orders)

Page sections in order: Customer (`components/sales/CustomerSearch.tsx` or new name/phone/e-mail) → Products (search shop products via existing catalogue client, variant select, qty, remove) → "Handed over in person" checkbox (only when a physical item is present) → Delivery address (customer's saved addresses via existing admin customer address API if present, else new-address form; hidden when handed over or no physical items) → Coupon → Price summary (debounced `POST /quote`, shows items, GST, shipping, total) → Payment option (4 radios; link: SMS/e-mail checkboxes + expiry days; manual: method + reference) → Note → "Place order". Result: order id, total, link with Copy, link to order detail.

- [ ] Step 1: Implement; `npx tsc --noEmit -p apps/admin` → 0; `npx eslint` on changed files → clean.
- [ ] Step 2: Commit `feat(admin): order product for customer screen`.

### Task 7: Verify and ship

- [ ] `npx tsc --noEmit -p apps/api`, `npx vitest run tests/unit` (api), admin tsc → all green.
- [ ] Update spec status to "approved, implemented"; `git push origin main` (owner asked to push).

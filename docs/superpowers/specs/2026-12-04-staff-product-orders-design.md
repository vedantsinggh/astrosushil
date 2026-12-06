# Staff product orders ("Order product for customer") — design

Date: 2026-12-04 · Status: approved by owner and implemented

## Intent

Staff take shop (product) orders on a customer's behalf from the admin panel. Two situations, both
in scope (owner, 2026-12-04):

- **Remote**: the customer phones or messages (e.g. WhatsApp) to order.
- **In person**: staff sell to a customer who is in front of them.

The customer may already have an account, or may be new. Staff decide per order how the customer
is paid for and whether the customer is notified.

## Goals

- Admin screen "Order product for customer" that places a shop order for an existing or a new customer.
- One or more products per order, with variant and quantity.
- A delivery address when any item is physical: one of the customer's saved addresses, or a new one
  typed by staff (saved to the customer's account).
- **Handed over in person** (owner, 2026-12-04): for in-person sales staff tick "Handed over in
  person". Then no address is needed, no shipping is charged, and the order is marked DELIVERED
  as soon as it is paid. (A handed-over order that is not paid yet stays in its unpaid state.)
- The order is priced by the same shop pricing as the website (catalogue price, GST, coupon,
  shipping rule incl. per-product India shipping). Staff never type a price.
- Payment options, as for staff report orders (owner decision 2026-12-02):
  - `PAYMENT_LINK` — Razorpay Payment Link; the existing `payment_link.paid` webhook settles it.
  - `MANUAL` — staff already collected the money (cash, UPI, bank transfer, card, cheque, other + reference).
  - `PAY_LATER` — waits unpaid; staff later mark it paid or cancel it.
  - `COMPLIMENTARY` — free (₹0), no invoice number used.
- Notifications (owner, 2026-12-04): the only per-order choice is how the payment link goes out
  (SMS and/or e-mail through Razorpay, or neither and staff copy it), exactly as on report orders.
  The order confirmation and later status messages (shipped, delivered, cancelled) are always
  sent, as for any website order.
- Once paid, the order is fulfilled exactly like a website order: stock taken, digital downloads
  granted, ledger row, INV-AS invoice number, shipping/status flow in Product Orders.
- Product Orders list and detail show "Placed by staff" (who, payment option, note, received payment).
- Waiting orders (`PAYMENT_LINK`, `PAY_LATER`): mark paid (manual payment), cancel (also cancels the
  link), resend link.
- Every state change is audit-logged via `adminService.logAction`; customer creation is audited too.

## Non-goals

- Staff-entered custom prices, per-line price overrides, or a typed order discount (a coupon only).
- Cash on delivery (the shop refuses COD; unchanged).
- Changing the existing "Order report for customer" screen's behaviour.
- Orders mixing reports and products.

## Anti-goals

- A second pricing, stock or paid-effects path. Everything goes through `priceCart`,
  `shopOrdersService.createFromDraft`-equivalent creation and `shopOrdersService.applyPaidEffects`.
- Copying the report-order customer/payment code: shared parts are moved out and reused.
- Business logic in the admin UI.

## Approaches considered

- **A. New staff product order flow beside staff report orders (chosen by owner).** New API module
  and admin screen; shared customer-resolution and manual-payment code extracted from
  `staff-report-orders.service.ts`. Low risk to the live report-order flow.
- B. One combined "Order for customer" screen for reports and products. One place for staff, but
  reworks the live report-order screen and service.
- C. Staff fill the customer's cart and send a checkout link. Least code, but no cash/in-person sales
  and new customers must sign in first.

## How it works

### API (`apps/api`)

New `modules/shop-orders/staff-product-orders.service.ts` + `.routes.ts`, registered under the admin
prefix, with `fastify.authorize(staff roles)` and `checkPermission` on every route:

| Route | Permission |
|---|---|
| `GET  /admin/shop-orders/staff` (list staff-placed product orders) | `orders:read` |
| `GET  /admin/shop-orders/staff/customers?search=` (reuse existing customer search if one exists) | `orders:read` |
| `POST /admin/shop-orders/staff/quote` (price a selection for a customer/address, no order made) | `orders:create` |
| `POST /admin/shop-orders/staff` (create) | `orders:create` |
| `POST /admin/shop-orders/staff/:orderId/mark-paid` | `orders:create` |
| `POST /admin/shop-orders/staff/:orderId/cancel` | `orders:create` |
| `POST /admin/shop-orders/staff/:orderId/resend-link` | `orders:create` |

`orders:create` is a new permission, granted by default to SUPER_ADMIN and ADMIN (same as
`reports:create`).

Create input (zod, strict): `userId` **or** new customer `{ name, phone, email? }`;
`items: [{ productId, variantId?, quantity }]`; `address`: `{ addressId }` or a new address
(fields of `ShippingAddress`); `couponCode?`; `payment` (one of the four options, with
`notifySms`/`notifyEmail`/`expiresInDays` for links and `received {method, reference}` for manual);
`handedOver?: boolean`; `note?`. All amounts are INR; staff orders are never converted to another
currency (paidCurrency INR, paidAmountMinor = amount).

Flow:
1. Resolve customer (shared helper, extracted from staff report orders: existing user by id, or new
   OTP-login user; conflict if phone/e-mail already used).
2. Resolve/save the address (must belong to the customer). Skipped when `handedOver`.
3. Price via the shop pricing engine with the address's country code (same code as
   `ProductsService.priceSelections`), refuse unavailable / out-of-stock lines. When `handedOver`,
   shipping is 0 (no physical shipping: priced with no shipping charge, not a new pricing path).
4. Create the order and its ShopOrder like `createFromDraft`, but **without a Razorpay gateway
   order** (gateway none, as report orders do), `paymentMethod MANUAL` until a link is paid.
5. Store `metadata.staffOrder` (same shape as report orders: createdBy, option, note, paymentLink,
   received) so the existing `payment_link.paid` webhook binding works unchanged.
6. `MANUAL`/`COMPLIMENTARY`: settle at once in one transaction: order PAID, `applyPaidEffects`,
   fulfilment units, `settleOrderPaid` (ledger + invoice; ₹0 = no invoice number). When
   `handedOver`, the ShopOrder moves to DELIVERED once paid (also when a link or mark-paid settles it).
7. Notifications: payment-link SMS/e-mail through Razorpay per the flags; the normal order
   confirmation and status messages go through `notifyOrderStatus` unchanged.

### Admin (`apps/admin`)

- New page `/shop-orders/new` ("Order product for customer"), linked from Product Orders and the
  sidebar under Sales, shown only with `orders:create`.
- Sections: Customer (search existing / new) → Products (picker, variant, qty) → Delivery address
  (saved list or new form; hidden when no physical items) → Price summary (from `/quote`) →
  Payment option → Notifications → Note → Place order.
- Result view: order id, total, payment link with copy button when made.
- Product Orders list/detail: "Placed by staff" badge and a staff panel with mark paid / cancel /
  resend link for waiting orders.

### Tests

Unit tests for the service: each payment option, new vs existing customer, address ownership, India
shipping via quote, stock refusal, notification flags, webhook settlement of a staff product order,
mark-paid and cancel transitions, permission checks on routes.

## Decided by the owner

- Approach A (2026-12-04).
- Both remote and in-person cases; staff choose notifications per order (2026-12-04).
- All four payment options (from the 2026-12-02 report-order decision, applied here).
- "Handed over in person" option: no address, no shipping, delivered once paid (2026-12-04).
- Notification choice = payment-link delivery only; order confirmation always sent (2026-12-04).

## Builder's calls (proposed, correct if wrong)

- New permission `orders:create` rather than reusing `orders:update`.
- New address typed by staff is saved to the customer's address book.
- Staff orders show in the normal Product Orders list (with a badge), not a separate list page;
  the `GET /staff` list is for a "Placed by staff" filter.
- An unpaid `PAY_LATER`/link order does not hold stock; stock is taken when paid (as website orders).
- Complimentary: the order is priced normally, then made ₹0 for the whole order including shipping;
  the list total is kept in `metadata.staffOrder` for records; no invoice number (as report orders).
  The ₹0 order is created without the `createFromDraft` "total must be > 0" check (staff path only).
- No typed staff discount; coupon only, so the shared website pricing engine is not changed.
- Always INR.

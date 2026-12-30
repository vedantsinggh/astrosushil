"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CustomerOption, errorMessage } from "../../../lib/api/sales";
import {
  copyText,
  MANUAL_PAYMENT_METHODS,
  ManualPaymentMethod,
  PAYMENT_METHOD_LABELS,
  PAYMENT_OPTION_LABELS,
  PaymentOption,
  StaffPaymentInput,
  staffOrderState,
} from "../../../lib/api/report-orders";
import {
  AddressChoice,
  createStaffProductOrder,
  CreateStaffProductOrderInput,
  listCustomerAddresses,
  NewAddressInput,
  quoteStaffProductOrder,
  SavedAddress,
  StaffProductOrder,
  StaffProductQuote,
} from "../../../lib/api/product-orders";
import { fetchShopProducts, ShopProduct } from "../../../lib/api/catalogue";
import { formatDateTime, formatPaise } from "../../../components/sales/format";
import { CustomerSearch } from "../../../components/sales/CustomerSearch";
import {
  Badge,
  ConfirmDialog,
  ErrorBanner,
  Field,
  InfoBox,
  KeyValue,
  PageHeader,
  RequirePermission,
  SectionTitle,
  smallButton,
  tinyButton,
  useDebounced,
} from "../../../components/sales/ui";

/** A product line chosen by staff. `variantId` is the variant's stable code. */
interface Line {
  product: ShopProduct;
  variantId: string;
  quantity: number;
}

const PAYMENT_CHOICES: Array<{
  option: PaymentOption;
  label: string;
  hint: string;
}> = [
  {
    option: "PAYMENT_LINK",
    label: "Send Razorpay payment link",
    hint: "The customer pays online through the link; the order goes ahead once the payment arrives.",
  },
  {
    option: "MANUAL",
    label: "Payment already received",
    hint: "You collected the money (cash, UPI, bank transfer, ...). The order is paid at once and gets an invoice number.",
  },
  {
    option: "PAY_LATER",
    label: "Customer will pay later (mark paid later)",
    hint: "The order waits unpaid. Mark it paid from the order page when the customer pays.",
  },
  {
    option: "COMPLIMENTARY",
    label: "Complimentary (free)",
    hint: "No charge (shipping included) and no invoice number. No coupon applies.",
  },
];

const emptyAddress: NewAddressInput = {
  fullName: "",
  phoneNumber: "",
  addressLine1: "",
  addressLine2: "",
  landmark: "",
  city: "",
  state: "",
  postalCode: "",
  country: "India",
  countryCode: "IN",
};

function parseShippingPaise(value: string): number | undefined | null {
  if (value.trim() === "") return undefined;
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value.trim())) return null;
  if (Number(value) > 20_000_000) return null;
  const paise = Math.round(Number(value) * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}

function gstSummaryLabel(taxPaise: number, taxAddedPaise: number): string {
  if (taxPaise <= 0) return "GST";
  if (taxAddedPaise <= 0) return "GST (Included)";
  if (taxAddedPaise >= taxPaise) return "GST (Added)";
  return "GST (Included + Added)";
}

function ProductSearch({ onPick }: { onPick: (product: ShopProduct) => void }) {
  const [term, setTerm] = useState("");
  const debounced = useDebounced(term, 350);
  const [results, setResults] = useState<ShopProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    fetchShopProducts({
      search: debounced.trim(),
      limit: 10,
      isPublished: "true",
    })
      .then((res) => {
        if (!cancelled) setResults(res.products);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  return (
    <div>
      <input
        type="text"
        className="input-control"
        placeholder="Search products by name"
        maxLength={100}
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      <div
        style={{
          border: "1px solid var(--border-color)",
          borderRadius: "var(--radius-sm)",
          marginTop: "0.4rem",
          maxHeight: "240px",
          overflowY: "auto",
        }}
      >
        {error ? (
          <div
            style={{
              padding: "0.6rem",
              fontSize: "0.8rem",
              color: "var(--badge-danger-text)",
            }}
          >
            {error}
          </div>
        ) : isLoading ? (
          <div
            style={{
              padding: "0.6rem",
              fontSize: "0.8rem",
              color: "var(--text-muted)",
            }}
          >
            Searching…
          </div>
        ) : results.length === 0 ? (
          <div
            style={{
              padding: "0.6rem",
              fontSize: "0.8rem",
              color: "var(--text-muted)",
            }}
          >
            No products found.
          </div>
        ) : (
          results.map((p) => (
            <div
              key={p.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.45rem 0.6rem",
                borderBottom: "1px solid var(--border-color)",
              }}
            >
              <div style={{ fontSize: "0.82rem", minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div
                  style={{
                    color: "var(--text-secondary)",
                    fontSize: "0.75rem",
                  }}
                >
                  {formatPaise(p.priceWithGst)} · {p.type}
                  {p.type === "physical" ? ` · stock ${p.stock}` : ""}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={tinyButton}
                onClick={() => onPick(p)}
              >
                Add
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function OrderResult({
  order,
  onAnother,
}: {
  order: StaffProductOrder;
  onAnother: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const state = staffOrderState(order);
  return (
    <div>
      <PageHeader
        crumbs={[
          { label: "Product Orders", href: "/shop-orders" },
          { label: "Order product for customer" },
        ]}
        title="Product order created"
      />
      <div className="card" style={{ maxWidth: 620 }}>
        <SectionTitle>
          {order.items
            .map(
              (i) =>
                `${i.title}${i.variantLabel ? ` (${i.variantLabel})` : ""} × ${i.quantity}`,
            )
            .join(", ")}
        </SectionTitle>
        <KeyValue label="Customer">
          {order.customer.fullName ||
            order.customer.phoneNumber ||
            order.customer.email}
        </KeyValue>
        <KeyValue label="Status">
          <Badge tone={state.tone}>{state.label}</Badge>
        </KeyValue>
        <KeyValue label="Payment">
          {order.paymentOption
            ? PAYMENT_OPTION_LABELS[order.paymentOption]
            : "—"}
        </KeyValue>
        {order.handedOver && (
          <KeyValue label="Delivery">Handed over in person</KeyValue>
        )}
        {order.discountPaise > 0 && (
          <KeyValue label="Discount">
            − {formatPaise(order.discountPaise)}
          </KeyValue>
        )}
        <KeyValue label="Shipping">{formatPaise(order.shippingPaise)}</KeyValue>
        {order.shippingOverridePaise !== null && (
          <KeyValue label="Default shipping">
            {formatPaise(order.defaultShippingPaise ?? 0)}
          </KeyValue>
        )}
        <KeyValue label="GST">{formatPaise(order.taxPaise)}</KeyValue>
        <KeyValue label="Total amount">
          {formatPaise(order.amountPaise)}
        </KeyValue>
        {order.listTotalPaise !== null && (
          <KeyValue label="Value given free">
            {formatPaise(order.listTotalPaise)}
          </KeyValue>
        )}
        <KeyValue label="Invoice number">
          {order.invoiceNumber ||
            (order.paidAt && order.amountPaise > 0
              ? "Invoice being prepared"
              : "Issued when paid")}
        </KeyValue>
        {order.paymentLink && (
          <div style={{ marginTop: "1rem" }}>
            <div
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                color: "var(--text-secondary)",
                marginBottom: "0.25rem",
              }}
            >
              Payment link
            </div>
            <div
              style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
            >
              <input
                className="input-control"
                readOnly
                value={order.paymentLink.shortUrl}
                onFocus={(e) => e.target.select()}
              />
              <button
                type="button"
                className="btn btn-secondary"
                style={smallButton}
                onClick={async () =>
                  setCopied(
                    (await copyText(order.paymentLink?.shortUrl ?? ""))
                      ? "Copied"
                      : "Copy failed: select the link and copy it",
                  )
                }
              >
                Copy
              </button>
            </div>
            <div
              style={{
                fontSize: "0.75rem",
                color: "var(--text-muted)",
                marginTop: "0.25rem",
              }}
            >
              Valid until {formatDateTime(order.paymentLink.expiresAt)}
              {order.paymentLink.isTestMode
                ? " · Razorpay test mode: no real money is collected"
                : ""}
              {copied ? ` · ${copied}` : ""}
            </div>
          </div>
        )}
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            marginTop: "1rem",
            flexWrap: "wrap",
          }}
        >
          <Link href={`/shop-orders/${order.id}`} className="btn btn-primary">
            Open order
          </Link>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onAnother}
          >
            Order more products
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderProductScreen({ onAnother }: { onAnother: () => void }) {
  const [customerKind, setCustomerKind] = useState<"existing" | "new">(
    "existing",
  );
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  const [lines, setLines] = useState<Line[]>([]);
  const [handedOver, setHandedOver] = useState(false);

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [addressKind, setAddressKind] = useState<"saved" | "new">("saved");
  const [addressId, setAddressId] = useState("");
  const [newAddress, setNewAddress] = useState<NewAddressInput>(emptyAddress);

  const [couponCode, setCouponCode] = useState("");
  const [shippingOverrideText, setShippingOverrideText] = useState("");
  const [paymentOption, setPaymentOption] =
    useState<PaymentOption>("PAYMENT_LINK");
  const [notifySms, setNotifySms] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [expiresText, setExpiresText] = useState("7");
  const [method, setMethod] = useState<ManualPaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  const [quote, setQuote] = useState<StaffProductQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [pendingBody, setPendingBody] =
    useState<CreateStaffProductOrderInput | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [created, setCreated] = useState<StaffProductOrder | null>(null);

  const existingId = customerKind === "existing" ? customer?.id : undefined;
  const hasPhysical = lines.some((l) => l.product.type === "physical");
  const ships = hasPhysical && !handedOver;
  const isFree = paymentOption === "COMPLIMENTARY";
  const shippingOverridePaise = parseShippingPaise(shippingOverrideText);

  // The customer's saved addresses (new customers have none).
  useEffect(() => {
    setAddresses([]);
    setAddressId("");
    if (!existingId) {
      setAddressKind("new");
      return;
    }
    let cancelled = false;
    listCustomerAddresses(existingId)
      .then((rows) => {
        if (cancelled) return;
        setAddresses(rows);
        setAddressKind(rows.length > 0 ? "saved" : "new");
        setAddressId(rows.find((a) => a.isDefault)?.id ?? rows[0]?.id ?? "");
      })
      .catch(() => {
        if (!cancelled) setAddressKind("new");
      });
    return () => {
      cancelled = true;
    };
  }, [existingId]);

  // What the live price needs to know about the address: a saved one, or the typed country.
  const savedAddressId =
    ships && addressKind === "saved" && addressId ? addressId : undefined;
  const typedCountry =
    ships &&
    addressKind === "new" &&
    /^[A-Za-z]{2}$/.test(newAddress.countryCode ?? "")
      ? (newAddress.countryCode ?? "").toUpperCase()
      : undefined;
  const addressKnown = Boolean(savedAddressId || typedCountry);

  const itemsInput = useMemo(
    () =>
      lines.map((l) => ({
        productId: l.product.id,
        ...(l.variantId ? { variantId: l.variantId } : {}),
        quantity: l.quantity,
      })),
    [lines],
  );
  const quoteKey = JSON.stringify({
    itemsInput,
    existingId,
    handedOver,
    savedAddressId,
    typedCountry,
    coupon: isFree ? "" : couponCode.trim(),
    shippingOverridePaise,
  });
  const debouncedQuoteKey = useDebounced(quoteKey, 400);

  // Live price from the server (the same pricing as the website checkout).
  useEffect(() => {
    if (itemsInput.length === 0) {
      setQuote(null);
      setQuoteError(null);
      return;
    }
    if (shippingOverridePaise === null) {
      setQuoteError(
        "Enter a valid non-negative shipping amount with up to two decimal places.",
      );
      return;
    }
    const code = isFree ? "" : couponCode.trim();
    let cancelled = false;
    quoteStaffProductOrder({
      ...(existingId ? { userId: existingId } : {}),
      items: itemsInput,
      handedOver: hasPhysical && handedOver,
      ...(savedAddressId && existingId
        ? { address: { addressId: savedAddressId } }
        : typedCountry
          ? { countryCode: typedCountry }
          : {}),
      ...(code.length >= 3 && existingId ? { couponCode: code } : {}),
      ...(typeof shippingOverridePaise === "number"
        ? { shippingOverridePaise }
        : {}),
    })
      .then((q) => {
        if (!cancelled) {
          setQuote(q);
          setQuoteError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setQuoteError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuoteKey]);

  const addProduct = (product: ShopProduct) => {
    setLines((current) => {
      const variantId = product.variants[0]?.id ?? "";
      const same = current.findIndex(
        (l) => l.product.id === product.id && l.variantId === variantId,
      );
      if (same >= 0)
        return current.map((l, i) =>
          i === same ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l,
        );
      return [...current, { product, variantId, quantity: 1 }];
    });
  };
  const updateLine = (index: number, patch: Partial<Line>) =>
    setLines((current) =>
      current.map((l, i) => (i === index ? { ...l, ...patch } : l)),
    );
  const removeLine = (index: number) =>
    setLines((current) => current.filter((_, i) => i !== index));
  const setAddr = (patch: Partial<NewAddressInput>) =>
    setNewAddress((a) => ({ ...a, ...patch }));

  const build = (): {
    errors: string[];
    body: CreateStaffProductOrderInput | null;
  } => {
    const problems: string[] = [];
    if (customerKind === "existing" && !customer)
      problems.push("Choose the customer");
    if (customerKind === "new") {
      if (!name.trim()) problems.push("Enter the new customer's name");
      if (phone.trim().length < 6)
        problems.push("Enter the new customer's phone number");
    }
    if (lines.length === 0) problems.push("Add at least one product");
    if (shippingOverridePaise === null)
      problems.push(
        "Enter a valid non-negative shipping amount with up to two decimal places",
      );
    if (typeof shippingOverridePaise === "number" && !ships)
      problems.push(
        "Shipping can only be overridden for a shipped physical product order",
      );
    if (
      lines.some(
        (l) =>
          !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 99,
      )
    )
      problems.push("Quantities must be 1 to 99");

    let address: AddressChoice | undefined;
    if (ships) {
      if (addressKind === "saved") {
        if (!addressId) problems.push("Choose a delivery address");
        else address = { addressId };
      } else {
        const a = newAddress;
        if (
          !a.fullName.trim() ||
          !a.phoneNumber.trim() ||
          !a.addressLine1.trim() ||
          !a.city.trim() ||
          !a.state.trim() ||
          !a.postalCode.trim()
        ) {
          problems.push(
            "Fill in the delivery address (name, phone, address, city, state and PIN code)",
          );
        } else if (!/^[A-Za-z]{2}$/.test(a.countryCode ?? "")) {
          problems.push("The country code must be 2 letters, e.g. IN");
        } else {
          address = {
            fullName: a.fullName.trim(),
            phoneNumber: a.phoneNumber.trim(),
            addressLine1: a.addressLine1.trim(),
            ...(a.addressLine2?.trim()
              ? { addressLine2: a.addressLine2.trim() }
              : {}),
            ...(a.landmark?.trim() ? { landmark: a.landmark.trim() } : {}),
            city: a.city.trim(),
            state: a.state.trim(),
            postalCode: a.postalCode.trim(),
            country: (a.country ?? "").trim() || "India",
            countryCode: (a.countryCode ?? "IN").toUpperCase(),
          };
        }
      }
    }

    let payment: StaffPaymentInput | null = null;
    if (paymentOption === "PAYMENT_LINK") {
      const days = Number(expiresText);
      if (!Number.isInteger(days) || days < 1 || days > 30)
        problems.push("The link must be valid for 1 to 30 days");
      else
        payment = {
          option: "PAYMENT_LINK",
          notifySms,
          notifyEmail,
          expiresInDays: days,
        };
    } else if (paymentOption === "MANUAL") {
      payment = {
        option: "MANUAL",
        received: {
          method,
          ...(reference.trim() ? { reference: reference.trim() } : {}),
        },
      };
    } else {
      payment = { option: paymentOption };
    }

    const code = couponCode.trim();
    if (!isFree && code && (code.length < 3 || code.length > 20))
      problems.push("The coupon code must be 3 to 20 characters");
    if (note.length > 1000)
      problems.push("The note can be at most 1000 characters");

    if (problems.length > 0 || !payment)
      return { errors: problems, body: null };
    return {
      errors: problems,
      body: {
        ...(customerKind === "existing" && customer
          ? { userId: customer.id }
          : {
              name: name.trim(),
              phone: phone.trim(),
              ...(email.trim() ? { email: email.trim() } : {}),
            }),
        items: itemsInput,
        handedOver: hasPhysical && handedOver,
        ...(address ? { address } : {}),
        ...(typeof shippingOverridePaise === "number"
          ? { shippingOverridePaise }
          : {}),
        payment,
        ...(!isFree && code ? { couponCode: code } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
    };
  };

  const review = (event: React.FormEvent) => {
    event.preventDefault();
    const result = build();
    setErrors(result.errors);
    setSaveError(null);
    if (result.body) setPendingBody(result.body);
  };

  const confirm = async () => {
    if (!pendingBody) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      setCreated(await createStaffProductOrder(pendingBody));
      setPendingBody(null);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setIsSaving(false);
    }
  };

  if (created) return <OrderResult order={created} onAnother={onAnother} />;

  const radioRow: React.CSSProperties = {
    display: "flex",
    gap: "0.6rem",
    alignItems: "flex-start",
    padding: "0.6rem 0.75rem",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
  };
  const grid: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
    gap: "1rem",
  };

  return (
    <form onSubmit={review}>
      <PageHeader
        crumbs={[
          { label: "Product Orders", href: "/shop-orders" },
          { label: "Order product for customer" },
        ]}
        title="Order product for customer"
        subtitle="Place a product order on behalf of a customer and choose how it is paid"
        actions={
          <Link
            href="/shop-orders"
            className="btn btn-secondary"
            style={smallButton}
          >
            Cancel
          </Link>
        }
      />

      {errors.length > 0 && (
        <div
          role="alert"
          className="badge badge-danger"
          style={{
            display: "block",
            padding: "0.85rem 1rem",
            borderRadius: "var(--radius-md)",
            marginBottom: "1rem",
            whiteSpace: "normal",
            textTransform: "none",
          }}
        >
          <div style={{ fontWeight: 700 }}>Please fix the following:</div>
          <ul style={{ margin: "0.25rem 0 0 1.25rem" }}>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="card" style={{ marginBottom: "1.5rem" }}>
        <SectionTitle>1. Customer</SectionTitle>
        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
          <button
            type="button"
            className={`btn ${customerKind === "existing" ? "btn-primary" : "btn-secondary"}`}
            style={smallButton}
            onClick={() => setCustomerKind("existing")}
          >
            Existing customer
          </button>
          <button
            type="button"
            className={`btn ${customerKind === "new" ? "btn-primary" : "btn-secondary"}`}
            style={smallButton}
            onClick={() => setCustomerKind("new")}
          >
            New customer
          </button>
        </div>
        {customerKind === "existing" ? (
          customer ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.75rem",
                background: "var(--bg-subtle)",
                padding: "0.75rem",
                borderRadius: "var(--radius-sm)",
              }}
            >
              <div style={{ fontSize: "0.9rem" }}>
                <strong>{customer.fullName || "No name"}</strong>
                <div
                  style={{ color: "var(--text-secondary)", fontSize: "0.8rem" }}
                >
                  {[customer.phoneNumber, customer.email]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={smallButton}
                onClick={() => setCustomer(null)}
              >
                Change
              </button>
            </div>
          ) : (
            <CustomerSearch onPick={setCustomer} />
          )
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "1rem",
              }}
            >
              <Field label="Full name *">
                <input
                  className="input-control"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="Phone * (with country code)">
                <input
                  className="input-control"
                  maxLength={20}
                  placeholder="+919876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </Field>
              <Field
                label="E-mail"
                hint="Needed for order e-mails and for sending the payment link by e-mail"
              >
                <input
                  type="email"
                  className="input-control"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            </div>
            <p
              style={{
                color: "var(--text-muted)",
                fontSize: "0.75rem",
                marginTop: "0.5rem",
              }}
            >
              A customer account is created without a password; the customer
              signs in with a one-time code. If the phone or e-mail already
              belongs to an account the order is refused: choose that customer
              under “Existing customer” instead.
            </p>
          </>
        )}
      </div>

      <div className="card" style={{ marginBottom: "1.5rem" }}>
        <SectionTitle>2. Products</SectionTitle>
        {lines.length > 0 && (
          <div className="table-container" style={{ marginBottom: "1rem" }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Variant</th>
                  <th style={{ width: 110 }}>Quantity</th>
                  <th style={{ textAlign: "right" }}>Price (with GST)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const variant = line.product.variants.find(
                    (v) => v.id === line.variantId,
                  );
                  return (
                    <tr key={`${line.product.id}:${index}`}>
                      <td style={{ fontWeight: 600, fontSize: "0.85rem" }}>
                        {line.product.name}
                      </td>
                      <td>
                        {line.product.variants.length > 0 ? (
                          <select
                            className="input-control"
                            value={line.variantId}
                            onChange={(e) =>
                              updateLine(index, { variantId: e.target.value })
                            }
                          >
                            {line.product.variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name}: {v.value}
                              </option>
                            ))}
                          </select>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          className="input-control"
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(index, {
                              quantity: Math.max(
                                1,
                                Math.min(99, Number(e.target.value) || 1),
                              ),
                            })
                          }
                        />
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {formatPaise(
                          (variant?.priceWithGst ?? line.product.priceWithGst) *
                            line.quantity,
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={tinyButton}
                          onClick={() => removeLine(index)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <ProductSearch onPick={addProduct} />
        {hasPhysical && (
          <label
            style={{
              display: "flex",
              gap: "0.5rem",
              alignItems: "flex-start",
              marginTop: "1rem",
              fontSize: "0.88rem",
            }}
          >
            <input
              type="checkbox"
              checked={handedOver}
              onChange={(e) => setHandedOver(e.target.checked)}
              style={{ marginTop: "0.2rem" }}
            />
            <span>
              <strong>Handed over in person</strong>
              <span
                style={{
                  display: "block",
                  color: "var(--text-secondary)",
                  fontSize: "0.78rem",
                }}
              >
                The customer takes the goods now: no delivery address, no
                shipping charge, and the order is marked delivered once paid.
              </span>
            </span>
          </label>
        )}
      </div>

      {ships && (
        <div className="card" style={{ marginBottom: "1.5rem" }}>
          <SectionTitle>3. Delivery address</SectionTitle>
          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
            <button
              type="button"
              className={`btn ${addressKind === "saved" ? "btn-primary" : "btn-secondary"}`}
              style={smallButton}
              disabled={addresses.length === 0}
              onClick={() => setAddressKind("saved")}
            >
              Saved address
            </button>
            <button
              type="button"
              className={`btn ${addressKind === "new" ? "btn-primary" : "btn-secondary"}`}
              style={smallButton}
              onClick={() => setAddressKind("new")}
            >
              New address
            </button>
          </div>
          {addressKind === "saved" && addresses.length > 0 ? (
            <Field label="Address *">
              <select
                className="input-control"
                value={addressId}
                onChange={(e) => setAddressId(e.target.value)}
              >
                <option value="">Choose…</option>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} · {a.addressLine1}, {a.city}, {a.state}{" "}
                    {a.postalCode} ({a.countryCode})
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <>
              <div style={grid}>
                <Field label="Recipient name *">
                  <input
                    className="input-control"
                    maxLength={100}
                    value={newAddress.fullName}
                    onChange={(e) => setAddr({ fullName: e.target.value })}
                  />
                </Field>
                <Field label="Phone *">
                  <input
                    className="input-control"
                    maxLength={20}
                    value={newAddress.phoneNumber}
                    onChange={(e) => setAddr({ phoneNumber: e.target.value })}
                  />
                </Field>
                <Field label="Address line 1 *" span={2}>
                  <input
                    className="input-control"
                    maxLength={200}
                    value={newAddress.addressLine1}
                    onChange={(e) => setAddr({ addressLine1: e.target.value })}
                  />
                </Field>
                <Field label="Address line 2" span={2}>
                  <input
                    className="input-control"
                    maxLength={200}
                    value={newAddress.addressLine2}
                    onChange={(e) => setAddr({ addressLine2: e.target.value })}
                  />
                </Field>
                <Field label="Landmark">
                  <input
                    className="input-control"
                    maxLength={200}
                    value={newAddress.landmark}
                    onChange={(e) => setAddr({ landmark: e.target.value })}
                  />
                </Field>
                <Field label="City *">
                  <input
                    className="input-control"
                    maxLength={100}
                    value={newAddress.city}
                    onChange={(e) => setAddr({ city: e.target.value })}
                  />
                </Field>
                <Field label="State *">
                  <input
                    className="input-control"
                    maxLength={100}
                    value={newAddress.state}
                    onChange={(e) => setAddr({ state: e.target.value })}
                  />
                </Field>
                <Field label="PIN / postal code *">
                  <input
                    className="input-control"
                    maxLength={12}
                    value={newAddress.postalCode}
                    onChange={(e) => setAddr({ postalCode: e.target.value })}
                  />
                </Field>
                <Field label="Country">
                  <input
                    className="input-control"
                    maxLength={60}
                    value={newAddress.country}
                    onChange={(e) => setAddr({ country: e.target.value })}
                  />
                </Field>
                <Field label="Country code *" hint="2 letters; IN for India">
                  <input
                    className="input-control"
                    maxLength={2}
                    value={newAddress.countryCode}
                    onChange={(e) =>
                      setAddr({ countryCode: e.target.value.toUpperCase() })
                    }
                  />
                </Field>
              </div>
              <p
                style={{
                  color: "var(--text-muted)",
                  fontSize: "0.75rem",
                  marginTop: "0.5rem",
                }}
              >
                The new address is saved to the customer’s address book.
              </p>
            </>
          )}
        </div>
      )}

      {ships && (
        <div className="card" style={{ marginBottom: "1.5rem" }}>
          <SectionTitle>Shipping Charges</SectionTitle>
          <div
            style={{
              display: "grid",
              gap: "0.75rem",
            }}
          >
            <p
              style={{
                color: "var(--text-secondary)",
                fontSize: "0.85rem",
                margin: 0,
              }}
            >
              Default shipping amount:{" "}
              <strong>
                {quote
                  ? formatPaise(quote.defaultShippingPaise)
                  : "Shown after the server quote loads"}
              </strong>
            </p>
            <Field
              label="Shipping amount (₹)"
              hint="Leave blank to use the server-calculated default."
            >
              <input
                className="input-control"
                type="number"
                min="0"
                max="20000000"
                step="0.01"
                inputMode="decimal"
                value={shippingOverrideText}
                onChange={(event) =>
                  setShippingOverrideText(event.target.value)
                }
                placeholder={
                  quote
                    ? (quote.defaultShippingPaise / 100).toFixed(2)
                    : "Calculated at quote"
                }
                aria-label="Shipping charge in rupees"
              />
            </Field>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.6rem",
                alignItems: "center",
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShippingOverrideText("0")}
              >
                Free Shipping
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShippingOverrideText("")}
              >
                Reset to Default
              </button>
            </div>
          </div>
          {quote && (
            <p
              style={{
                color: "var(--text-secondary)",
                fontSize: "0.8rem",
                marginTop: "0.5rem",
              }}
            >
              The final payable amount uses the selected shipping charge.
            </p>
          )}
        </div>
      )}

      <div className="card" style={{ marginBottom: "1.5rem" }}>
        <SectionTitle>{ships ? "4" : "3"}. Payment</SectionTitle>
        <div
          role="radiogroup"
          aria-label="Payment"
          style={{ display: "grid", gap: "0.25rem", marginBottom: "1rem" }}
        >
          {PAYMENT_CHOICES.map((choice) => (
            <label
              key={choice.option}
              style={{
                ...radioRow,
                background:
                  paymentOption === choice.option
                    ? "var(--bg-subtle)"
                    : undefined,
              }}
            >
              <input
                type="radio"
                name="payment-option"
                checked={paymentOption === choice.option}
                onChange={() => setPaymentOption(choice.option)}
                style={{ marginTop: "0.2rem" }}
              />
              <span>
                <span style={{ fontWeight: 600, fontSize: "0.88rem" }}>
                  {choice.label}
                </span>
                <span
                  style={{
                    display: "block",
                    color: "var(--text-secondary)",
                    fontSize: "0.78rem",
                  }}
                >
                  {choice.hint}
                </span>
              </span>
            </label>
          ))}
        </div>

        {paymentOption === "PAYMENT_LINK" && (
          <div style={{ ...grid, marginBottom: "1rem" }}>
            <Field label="Razorpay sends the link by">
              <label
                style={{
                  display: "flex",
                  gap: "0.4rem",
                  alignItems: "center",
                  fontSize: "0.85rem",
                }}
              >
                <input
                  type="checkbox"
                  checked={notifySms}
                  onChange={(e) => setNotifySms(e.target.checked)}
                />{" "}
                SMS
              </label>
              <label
                style={{
                  display: "flex",
                  gap: "0.4rem",
                  alignItems: "center",
                  fontSize: "0.85rem",
                }}
              >
                <input
                  type="checkbox"
                  checked={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.checked)}
                />{" "}
                E-mail
              </label>
            </Field>
            <Field label="Link valid for (days) *" hint="1 to 30 days">
              <input
                type="number"
                min={1}
                max={30}
                className="input-control"
                value={expiresText}
                onChange={(e) => setExpiresText(e.target.value)}
              />
            </Field>
          </div>
        )}
        {paymentOption === "MANUAL" && (
          <div style={{ ...grid, marginBottom: "1rem" }}>
            <Field label="Paid by *">
              <select
                className="input-control"
                value={method}
                onChange={(e) =>
                  setMethod(e.target.value as ManualPaymentMethod)
                }
              >
                {MANUAL_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Reference (optional)"
              hint="UPI / bank reference, cheque number, ..."
            >
              <input
                className="input-control"
                maxLength={200}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
          </div>
        )}

        <div style={grid}>
          <Field
            label="Coupon code (optional)"
            hint={
              isFree
                ? "A complimentary order has no coupon"
                : customerKind === "new"
                  ? "Applied when the order is placed"
                  : undefined
            }
          >
            <input
              className="input-control"
              maxLength={20}
              disabled={isFree}
              value={isFree ? "" : couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
            />
          </Field>
          <Field
            label="Note (optional)"
            hint="Kept with the order for staff"
            span={2}
          >
            <textarea
              className="input-control"
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        </div>

        <ErrorBanner message={quoteError} />
        {quote && (
          <div style={{ maxWidth: 460, marginTop: "1rem" }}>
            {quote.items.some((i) => i.problem) && (
              <InfoBox tone="warning">
                {quote.items
                  .filter((i) => i.problem)
                  .map(
                    (i) =>
                      `${i.title ?? "A product"}: ${i.problem === "OUT_OF_STOCK" ? "not enough stock" : "not available"}`,
                  )
                  .join("; ")}
              </InfoBox>
            )}
            <KeyValue label="Subtotal">
              {formatPaise(quote.itemsTotalPaise)}
            </KeyValue>
            {quote.discountPaise > 0 && (
              <KeyValue label={`Coupon ${quote.couponCode ?? ""}`}>
                − {formatPaise(quote.discountPaise)}
              </KeyValue>
            )}
            {quote.couponError && (
              <KeyValue label="Coupon">{quote.couponError}</KeyValue>
            )}
            <KeyValue label="Shipping">
              {ships && !addressKnown
                ? "Choose an address"
                : formatPaise(quote.shippingPaise)}
            </KeyValue>
            <KeyValue
              label={gstSummaryLabel(quote.taxPaise, quote.taxAddedPaise)}
            >
              {formatPaise(quote.taxPaise)}
            </KeyValue>
            <KeyValue label={isFree ? "Value (customer pays ₹0)" : "Total"}>
              {formatPaise(quote.totalPaise)}
            </KeyValue>
          </div>
        )}
        <InfoBox>
          Prices, GST, coupon and shipping are calculated by the server, exactly
          as at the website checkout. The customer always gets the normal order
          confirmation and status messages.
        </InfoBox>
      </div>

      <div
        style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}
      >
        <Link href="/shop-orders" className="btn btn-secondary">
          Cancel
        </Link>
        <button type="submit" className="btn btn-primary">
          Review order
        </button>
      </div>

      {pendingBody && (
        <ConfirmDialog
          title="Place this product order?"
          confirmLabel="Place order"
          busy={isSaving}
          error={saveError}
          onConfirm={confirm}
          onCancel={() => setPendingBody(null)}
        >
          <KeyValue label="Customer">
            {customerKind === "existing"
              ? customer?.fullName || customer?.phoneNumber || customer?.email
              : `${name.trim()} (new, ${phone.trim()})`}
          </KeyValue>
          <KeyValue label="Products">
            {lines.map((l) => `${l.product.name} × ${l.quantity}`).join(", ")}
          </KeyValue>
          <KeyValue label="Delivery">
            {pendingBody.handedOver
              ? "Handed over in person"
              : ships
                ? "Shipped to the address"
                : "Nothing to ship"}
          </KeyValue>
          <KeyValue label="Payment">
            {
              PAYMENT_CHOICES.find(
                (c) => c.option === pendingBody.payment.option,
              )?.label
            }
          </KeyValue>
          {quote && (
            <KeyValue label="Total">
              {isFree ? "₹0 (complimentary)" : formatPaise(quote.totalPaise)}
            </KeyValue>
          )}
          <p style={{ marginTop: "0.75rem" }}>
            {pendingBody.payment.option === "PAYMENT_LINK"
              ? "A Razorpay payment link is created for the customer. The order goes ahead when the customer pays."
              : pendingBody.payment.option === "MANUAL"
                ? "The order is recorded as paid at once: stock is taken, it enters the transactions ledger and gets an invoice number."
                : pendingBody.payment.option === "PAY_LATER"
                  ? "The order waits unpaid until you mark it paid."
                  : "The products are given free of charge."}
          </p>
        </ConfirmDialog>
      )}
    </form>
  );
}

export default function OrderProductPage() {
  const [formKey, setFormKey] = useState(0);
  return (
    <RequirePermission permission="orders:create">
      <OrderProductScreen
        key={formKey}
        onAnother={() => setFormKey((k) => k + 1)}
      />
    </RequirePermission>
  );
}

import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import { Prisma } from "@prisma/client";
import { getCountries } from "libphonenumber-js";
import { config } from "../../config";
import { prisma } from "../../services/prisma.service";
import { logger } from "../../utils/logger";
import { computeGst } from "../products/shop-pricing";
import {
  resolveOrderShipping,
  resolveShippingPolicy,
} from "../products/shop-pricing";

export type MerchantInput = {
  offerId: string;
  contentLanguage: "en";
  feedLabel: "IN";
  productAttributes: {
    title: string;
    description: string;
    link: string;
    imageLink: string;
    additionalImageLinks?: string[];
    availability: "IN_STOCK" | "OUT_OF_STOCK";
    condition: "NEW";
    price: MerchantPrice;
    salePrice?: MerchantPrice;
    shipping: Array<{ country: string; service: string; price: MerchantPrice }>;
    gtins?: string[];
    mpn?: string;
    brand?: string;
  };
};
type MerchantPrice = { amountMicros: string; currencyCode: "INR" };
export type MerchantDestinationConfig = {
  countryCode: string;
  enabled: boolean;
  verifiedAt: Date | null;
  shippingService: string | null;
  shippingPriceMicros: bigint | null;
  removalRequestedAt?: Date | null;
  removalCompletedAt?: Date | null;
  lastReconciledAt?: Date | null;
};
type ProductStatus = {
  product?: string;
  dataSource?: string;
  productStatus?: {
    destinationStatuses?: Array<{
      reportingContext?: string;
      approvedCountries?: string[];
      pendingCountries?: string[];
      disapprovedCountries?: string[];
    }>;
    itemLevelIssues?: unknown[];
    googleExpirationDate?: string;
    lastUpdateDate?: string;
  };
};
type MerchantProduct = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  shortDescription: string | null;
  productType: string;
  requiresShipping: boolean;
  isPublished: boolean;
  isAvailable: boolean;
  stock: number;
  hasVariants: boolean;
  variantRows?: readonly unknown[];
  mrp: number | string | { toString(): string };
  price: number | string | { toString(): string };
  gstEnabled: boolean;
  gstRateBp: number | null;
  gstInclusive: boolean;
  thumbnailUrl: string | null;
  imageUrl: string | null;
  galleryImages: unknown;
  indiaShipping: "STANDARD" | "REDUCED" | "FREE" | null;
  metadata: unknown;
};
type MerchantDataSource = {
  name?: string;
  input?: string;
  primaryProductDataSource?: {
    feedLabel?: string;
    contentLanguage?: string;
  };
};

export function toMerchantMicros(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0)
    throw new Error("Merchant price must be a non-negative integer in paise");
  return String(paise * 10_000);
}
export function inrShippingPriceToMicros(amount: string): bigint {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amount))
    throw new Error(
      "Shipping price must be a non-negative INR amount with at most two decimal places",
    );
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(2, "0")) * 10_000n;
}
export function microsToInrShippingPrice(micros: bigint | null): string | null {
  if (micros === null) return null;
  if (micros < 0n || micros % 10_000n !== 0n)
    throw new Error("INR shipping price must be representable in paise");
  return `${micros / 1_000_000n}.${String((micros % 1_000_000n) / 10_000n).padStart(2, "0")}`;
}

export function isIso3166Alpha2CountryCode(countryCode: string): boolean {
  return (
    /^[A-Z]{2}$/.test(countryCode) &&
    countryCode !== "XK" &&
    countryCode !== "AC" &&
    countryCode !== "TA" &&
    getCountries().some((supportedCountry) => supportedCountry === countryCode)
  );
}

export type MerchantShippingPreview = {
  countryCode: string;
  checkoutPriceInr: string;
  configuredPriceInr: string | null;
  matchesCheckout: boolean;
  syncable: boolean;
  message: string | null;
};

export function previewMerchantShipping(
  product: MerchantProduct,
  destinations: readonly MerchantDestinationConfig[] = [],
): MerchantShippingPreview[] {
  const policy = resolveShippingPolicy();
  const countryCodes = [
    "IN",
    ...destinations
      .filter((destination) => destination.countryCode !== "IN")
      .map(({ countryCode }) => countryCode),
  ];

  return countryCodes.map((countryCode) => {
    const checkoutPricePaise = resolveOrderShipping(
      true,
      Number(product.price),
      policy,
      [product.indiaShipping ?? undefined],
      countryCode,
    ).shippingPaise;
    const destination = destinations.find(
      (candidate) => candidate.countryCode === countryCode,
    );
    const configuredPriceInr =
      countryCode === "IN"
        ? null
        : microsToInrShippingPrice(destination?.shippingPriceMicros ?? null);
    const checkoutPriceInr = microsToInrShippingPrice(
      BigInt(checkoutPricePaise) * 10_000n,
    )!;
    const matchesCheckout =
      countryCode === "IN" ||
      BigInt(checkoutPricePaise) * 10_000n ===
        (destination?.shippingPriceMicros ?? -1n);
    const thresholdBlocksExactMapping = policy.freeFromPaise !== null;
    const destinationNotReady =
      countryCode !== "IN" &&
      (!destination?.enabled ||
        !(destination.verifiedAt instanceof Date) ||
        !destination.shippingService?.trim() ||
        destination.removalRequestedAt != null);

    let message: string | null = null;
    if (thresholdBlocksExactMapping) {
      message =
        "Checkout free-shipping threshold depends on the complete order and cannot be represented by a product shipping attribute.";
    } else if (destinationNotReady) {
      message =
        "Destination must be verified, enabled, and not pending removal.";
    } else if (!matchesCheckout) {
      message = `Configured shipping is ${configuredPriceInr ?? "unset"} INR; checkout calculates ${checkoutPriceInr} INR.`;
    }

    return {
      countryCode,
      checkoutPriceInr,
      configuredPriceInr,
      matchesCheckout,
      syncable:
        !thresholdBlocksExactMapping && !destinationNotReady && matchesCheckout,
      message,
    };
  });
}

export type MerchantCountryDiagnosticStatus =
  | "APPROVED"
  | "PENDING"
  | "DISAPPROVED"
  | "NOT_SUBMITTED"
  | "UNKNOWN"
  | "REMOVAL_PENDING";

export function merchantCountryDiagnostics(
  destinationStatuses: unknown,
  destinations: readonly (Pick<MerchantDestinationConfig, "countryCode"> &
    Partial<
      Pick<
        MerchantDestinationConfig,
        | "enabled"
        | "removalRequestedAt"
        | "removalCompletedAt"
        | "lastReconciledAt"
      >
    >)[],
  wasSubmitted: boolean,
  statusFetchedAt: Date | null = null,
): Array<{
  countryCode: string;
  reportingContext: string;
  status: MerchantCountryDiagnosticStatus;
}> {
  const statuses = Array.isArray(destinationStatuses)
    ? (destinationStatuses as NonNullable<
        ProductStatus["productStatus"]
      >["destinationStatuses"])
    : undefined;

  const diagnostics: Array<{
    countryCode: string;
    reportingContext: string;
    status: MerchantCountryDiagnosticStatus;
  }> = [];

  for (const destination of destinations) {
    if (!wasSubmitted) {
      diagnostics.push({
        countryCode: destination.countryCode,
        reportingContext: "UNKNOWN",
        status:
          destination.removalRequestedAt && !destination.removalCompletedAt
            ? "REMOVAL_PENDING"
            : "NOT_SUBMITTED",
      });
      continue;
    }
    if (destination.removalRequestedAt && !destination.removalCompletedAt) {
      diagnostics.push({
        countryCode: destination.countryCode,
        reportingContext: "UNKNOWN",
        status: "REMOVAL_PENDING",
      });
      continue;
    }

    if (
      destination.lastReconciledAt &&
      (!statusFetchedAt || statusFetchedAt < destination.lastReconciledAt)
    ) {
      diagnostics.push({
        countryCode: destination.countryCode,
        reportingContext: "UNKNOWN",
        status: "NOT_SUBMITTED",
      });
      continue;
    }

    if (!statuses?.length) {
      diagnostics.push({
        countryCode: destination.countryCode,
        reportingContext: "UNKNOWN",
        status: "UNKNOWN",
      });
      continue;
    }

    for (const status of statuses) {
      const countryCode = destination.countryCode;
      let countryStatus: MerchantCountryDiagnosticStatus = "NOT_SUBMITTED";
      if (status.disapprovedCountries?.includes(countryCode)) {
        countryStatus = "DISAPPROVED";
      } else if (status.pendingCountries?.includes(countryCode)) {
        countryStatus = "PENDING";
      } else if (status.approvedCountries?.includes(countryCode)) {
        countryStatus = "APPROVED";
      }
      diagnostics.push({
        countryCode,
        reportingContext: status.reportingContext ?? "UNKNOWN",
        status: countryStatus,
      });
    }
  }
  return diagnostics;
}
export function merchantWriteAllowed(
  enabled: boolean,
  dryRun: boolean,
  hasDataSource: boolean,
): boolean {
  return enabled && !dryRun && hasDataSource;
}
export function merchantRetryDelayMs(
  attempt: number,
  retryAfterMs = 0,
): number {
  if (retryAfterMs > 0) return Math.min(retryAfterMs, 24 * 3600_000);
  return Math.min(
    24 * 3600_000,
    30_000 * 2 ** Math.max(0, Math.min(attempt - 1, 10)),
  );
}

export function merchantProductInputName(
  offerId: string,
  accountId = config.GOOGLE_MERCHANT_ACCOUNT_ID,
): string {
  const encodedId = Buffer.from(`en~IN~${offerId}`).toString("base64url");
  return `accounts/${accountId}/productInputs/${encodedId}`;
}

const baseUrl = (
  process.env.PUBLIC_SITE_URL ||
  process.env.WEBSITE_URL ||
  "https://astrosushil.com"
).replace(/\/$/, "");
export function isPublicHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const reservedHost =
      host === "localhost" ||
      [
        ".localhost",
        ".local",
        ".internal",
        ".test",
        ".example",
        ".invalid",
      ].some((suffix) => host.endsWith(suffix));
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !isIP(host) &&
      !reservedHost
    );
  } catch {
    return false;
  }
}
function validGtin(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(value)
  )
    return false;
  const digits = [...value].map(Number);
  const check = digits.pop()!;
  const sum = digits
    .reverse()
    .reduce(
      (total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1),
      0,
    );
  return (10 - (sum % 10)) % 10 === check;
}
export function merchantEligibility(product: MerchantProduct): {
  eligible: boolean;
  reason: string | null;
} {
  if (product.productType !== "PHYSICAL" || !product.requiresShipping)
    return { eligible: false, reason: "not_physical" };
  if (
    product.hasVariants ||
    (Array.isArray(product.variantRows) && product.variantRows.length > 0)
  )
    return {
      eligible: false,
      reason: "variants_require_separate_verified_offers",
    };
  if (!product.isPublished) return { eligible: false, reason: "unpublished" };
  if (!product.isAvailable) return { eligible: false, reason: "unavailable" };
  if (!isPublicHttpsUrl(`${baseUrl}/`))
    return { eligible: false, reason: "canonical_site_url_not_public_https" };
  const imageValues = [
    product.thumbnailUrl,
    product.imageUrl,
    ...(Array.isArray(product.galleryImages) ? product.galleryImages : []),
  ];
  if (!imageValues.some(isPublicHttpsUrl))
    return { eligible: false, reason: "public_https_image_required" };
  return { eligible: true, reason: null };
}
export const isMerchantEligible = (product: MerchantProduct) =>
  merchantEligibility(product).eligible;

export function toMerchantProduct(
  product: MerchantProduct,
  destinations: readonly MerchantDestinationConfig[] = [],
): MerchantInput {
  const eligibility = merchantEligibility(product);
  if (!eligibility.eligible)
    throw new Error(`Product is not eligible: ${eligibility.reason}`);
  const images = [
    product.thumbnailUrl,
    product.imageUrl,
    ...(Array.isArray(product.galleryImages) ? product.galleryImages : []),
  ].filter(
    (value, index, all): value is string =>
      isPublicHttpsUrl(value) && all.indexOf(value) === index,
  );
  if (!images[0])
    throw new Error(
      "Eligible physical product requires a public HTTPS image URL",
    );
  const mrp = Number(product.mrp);
  const price = Number(product.price);
  const gst = {
    enabled: Boolean(product.gstEnabled),
    rateBp: product.gstRateBp ?? 0,
    inclusive: Boolean(product.gstInclusive),
  };
  const regularCustomerPrice = computeGst(mrp, gst).total;
  const saleCustomerPrice = computeGst(price, gst).total;
  if (
    !Number.isSafeInteger(regularCustomerPrice) ||
    regularCustomerPrice <= 0 ||
    !Number.isSafeInteger(saleCustomerPrice) ||
    saleCustomerPrice <= 0
  ) {
    throw new Error(
      "Product must have positive valid MRP and customer price after GST",
    );
  }
  const hasSale = saleCustomerPrice < regularCustomerPrice;
  const rawMeta =
    product.metadata &&
    typeof product.metadata === "object" &&
    !Array.isArray(product.metadata)
      ? (product.metadata as Record<string, unknown>)
      : {};
  const brand = typeof rawMeta.brand === "string" ? rawMeta.brand.trim() : "";
  const gtins = Array.isArray(rawMeta.gtins)
    ? rawMeta.gtins.filter(validGtin)
    : Array.isArray(rawMeta.gtin)
      ? rawMeta.gtin.filter(validGtin)
      : [];
  const mpn = typeof rawMeta.mpn === "string" ? rawMeta.mpn.trim() : "";
  const activeDestinations = destinations.filter(
    (destination) =>
      destination.enabled &&
      destination.verifiedAt instanceof Date &&
      !destination.removalRequestedAt,
  );
  const shippingPreview = previewMerchantShipping(product, activeDestinations);
  const blockedShipping = shippingPreview.find(
    (shipping) => !shipping.syncable,
  );
  if (blockedShipping) {
    throw new Error(
      `${blockedShipping.countryCode} shipping cannot be synchronized: ${blockedShipping.message}`,
    );
  }
  const shippingPaise = resolveOrderShipping(
    true,
    price,
    resolveShippingPolicy(),
    [product.indiaShipping ?? undefined],
    "IN",
  ).shippingPaise;
  const internationalShipping = destinations
    .filter(
      (destination) =>
        destination.countryCode !== "IN" &&
        isIso3166Alpha2CountryCode(destination.countryCode) &&
        destination.enabled &&
        destination.verifiedAt instanceof Date &&
        !destination.removalRequestedAt &&
        Boolean(destination.shippingService?.trim()) &&
        destination.shippingPriceMicros !== null &&
        destination.shippingPriceMicros >= 0n &&
        previewMerchantShipping(product, [destination]).find(
          (shipping) => shipping.countryCode === destination.countryCode,
        )?.syncable,
    )
    .map((destination) => ({
      country: destination.countryCode,
      service: destination.shippingService!.trim(),
      price: {
        amountMicros: String(destination.shippingPriceMicros),
        currencyCode: "INR" as const,
      },
    }));
  const stock = Number(product.stock);
  return {
    offerId: product.id,
    contentLanguage: "en",
    feedLabel: "IN",
    productAttributes: {
      title: String(product.title).trim(),
      description: String(
        product.description || product.shortDescription || product.title,
      )
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
      link: `${baseUrl}/product/${encodeURIComponent(product.slug)}`,
      imageLink: images[0],
      ...(images.length > 1
        ? { additionalImageLinks: images.slice(1, 10) }
        : {}),
      availability: stock > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
      condition: "NEW",
      price: {
        amountMicros: toMerchantMicros(
          hasSale ? regularCustomerPrice : saleCustomerPrice,
        ),
        currencyCode: "INR",
      },
      ...(hasSale
        ? {
            salePrice: {
              amountMicros: toMerchantMicros(saleCustomerPrice),
              currencyCode: "INR",
            },
          }
        : {}),
      shipping: [
        {
          country: "IN",
          service: product.indiaShipping || "STANDARD",
          price: {
            amountMicros: toMerchantMicros(shippingPaise),
            currencyCode: "INR",
          },
        },
        ...internationalShipping,
      ],
      ...(gtins.length ? { gtins } : {}),
      ...(mpn ? { mpn } : {}),
      ...(brand ? { brand } : {}),
    },
  };
}

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;
export class MerchantApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfterMs = 0,
  ) {
    super(message);
    this.name = "MerchantApiError";
  }
  get retryable() {
    return (
      this.status === 429 ||
      this.status >= 500 ||
      this.status === 408 ||
      this.status === 0
    );
  }
}

export class MerchantApiClient {
  private token: { value: string; expiresAt: number } | null = null;
  private checkedSourceUntil = 0;
  constructor(
    private readonly options: {
      accountId: string;
      dataSourceId: string;
      credentialsPath: string;
      fetcher?: FetchLike;
      timeoutMs?: number;
    },
  ) {}
  private get fetcher(): FetchLike {
    return this.options.fetcher ?? fetch;
  }
  private async getToken(force = false): Promise<string> {
    if (!force && this.token && this.token.expiresAt > Date.now() + 60_000)
      return this.token.value;
    if (!this.options.credentialsPath)
      throw new MerchantApiError(
        401,
        "Merchant credentials file is not configured",
      );
    const credentials = JSON.parse(
      await readFile(this.options.credentialsPath, "utf8"),
    ) as { client_id?: string; client_secret?: string; refresh_token?: string };
    if (
      !credentials.client_id ||
      !credentials.client_secret ||
      !credentials.refresh_token
    )
      throw new MerchantApiError(
        401,
        "Merchant OAuth refresh credentials are incomplete",
      );
    const response = await this.fetcher("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: credentials.client_id,
        client_secret: credentials.client_secret,
        refresh_token: credentials.refresh_token,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
    });
    if (!response.ok)
      throw new MerchantApiError(
        response.status,
        response.status === 400
          ? "Merchant OAuth refresh rejected; credential may be expired or revoked"
          : `Merchant OAuth refresh failed (${response.status})`,
        retryAfter(response.headers),
      );
    const data = (await response.json()) as {
      access_token: string;
      expires_in?: number;
    };
    this.token = {
      value: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return this.token.value;
  }
  async request(
    path: string | URL,
    init: RequestInit = {},
    allowNotFound = false,
  ): Promise<unknown> {
    let token = await this.getToken();
    for (let authAttempt = 0; authAttempt < 2; authAttempt++) {
      let response: Response;
      try {
        response = await this.fetcher(path, {
          ...init,
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            ...init.headers,
          },
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
        });
      } catch (error) {
        if (error instanceof MerchantApiError) throw error;
        throw new MerchantApiError(
          0,
          error instanceof Error && error.name === "TimeoutError"
            ? "Merchant API request timed out"
            : "Merchant API network request failed",
        );
      }
      if (response.status === 401 && authAttempt === 0) {
        token = await this.getToken(true);
        continue;
      }
      if (allowNotFound && response.status === 404) return null;
      if (!response.ok)
        throw new MerchantApiError(
          response.status,
          `Merchant API request failed (${response.status})`,
          retryAfter(response.headers),
        );
      return response.status === 204 ? null : response.json();
    }
    throw new MerchantApiError(401, "Merchant API authorization failed");
  }
  private get productRoot() {
    return `https://merchantapi.googleapis.com/products/v1/accounts/${encodeURIComponent(this.options.accountId)}`;
  }
  private get sourceName() {
    return `accounts/${this.options.accountId}/dataSources/${this.options.dataSourceId}`;
  }
  async validateDataSource(): Promise<void> {
    if (!this.options.dataSourceId)
      throw new MerchantApiError(
        400,
        "Merchant data source ID is not configured",
      );
    if (this.checkedSourceUntil > Date.now()) return;
    const source = (await this.request(
      `https://merchantapi.googleapis.com/datasources/v1/${this.sourceName}`,
    )) as MerchantDataSource;
    const primary = source.primaryProductDataSource;
    if (source.name !== this.sourceName) {
      throw new MerchantApiError(
        403,
        "Merchant data source ID does not belong to the configured account",
      );
    }
    if (source.input !== "API" || !primary) {
      throw new MerchantApiError(
        403,
        "Merchant data source must be an owned API primary product source",
      );
    }
    if (primary.feedLabel && primary.feedLabel !== "IN") {
      throw new MerchantApiError(
        403,
        "Merchant data source feed label must match the stable IN product offer IDs",
      );
    }
    if (primary.contentLanguage && primary.contentLanguage !== "en") {
      throw new MerchantApiError(
        403,
        "Merchant data source language must match the English product feed",
      );
    }
    this.checkedSourceUntil = Date.now() + 5 * 60_000;
  }
  async upsert(input: MerchantInput): Promise<void> {
    await this.validateDataSource();
    const url = new URL(`${this.productRoot}/productInputs:insert`);
    url.searchParams.set("dataSource", this.sourceName);
    await this.request(url, { method: "POST", body: JSON.stringify(input) });
  }
  async delete(offerId: string): Promise<void> {
    await this.validateDataSource();
    const name = merchantProductInputName(offerId, this.options.accountId);
    const url = new URL(
      `https://merchantapi.googleapis.com/products/v1/${name}`,
    );
    url.searchParams.set("dataSource", this.sourceName);
    await this.request(url, { method: "DELETE" }, true);
  }
  async listStatuses(
    pageToken?: string,
  ): Promise<{ products: ProductStatus[]; nextPageToken?: string }> {
    const url = new URL(`${this.productRoot}/products`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    return (await this.request(url)) as {
      products: ProductStatus[];
      nextPageToken?: string;
    };
  }
}

function retryAfter(headers: Headers): number {
  const value = headers.get("retry-after");
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 24 * 3600_000);
  const date = Date.parse(value);
  return Number.isFinite(date)
    ? Math.min(Math.max(date - Date.now(), 0), 24 * 3600_000)
    : 0;
}
let client: MerchantApiClient | null = null;
function merchantClient() {
  client ??= new MerchantApiClient({
    accountId: config.GOOGLE_MERCHANT_ACCOUNT_ID,
    dataSourceId: config.GOOGLE_MERCHANT_DATA_SOURCE_ID,
    credentialsPath: config.GOOGLE_MERCHANT_CREDENTIALS_FILE,
  });
  return client;
}
async function releaseNewerClaim(id: string, version: number) {
  await prisma.merchantSyncJob.updateMany({
    where: { id, version: { gt: version }, status: "PROCESSING" },
    data: { status: "PENDING", availableAt: new Date(), lockedAt: null },
  });
}
export async function recoverStaleMerchantClaims(
  now = new Date(),
  database = prisma,
) {
  return database.merchantSyncJob.updateMany({
    where: {
      status: "PROCESSING",
      lockedAt: { lt: new Date(now.getTime() - 10 * 60_000) },
    },
    data: { status: "PENDING", lockedAt: null, availableAt: now },
  });
}

async function enqueueMerchantProductIds(productIds: string[]) {
  const uniqueProductIds = [...new Set(productIds)];
  if (!uniqueProductIds.length) return 0;

  await prisma.merchantSyncJob.createMany({
    data: uniqueProductIds.map((id) => ({ productId: id })),
    skipDuplicates: true,
  });
  await prisma.merchantSyncJob.updateMany({
    where: {
      productId: { in: uniqueProductIds },
      status: { not: "PROCESSING" },
    },
    data: {
      version: { increment: 1 },
      status: "PENDING",
      attempts: 0,
      availableAt: new Date(),
      lastError: null,
    },
  });
  // Invalidate an active snapshot but let its claim finish before the latest config is sent.
  await prisma.merchantSyncJob.updateMany({
    where: { productId: { in: uniqueProductIds }, status: "PROCESSING" },
    data: {
      version: { increment: 1 },
      availableAt: new Date(),
      lastError: null,
    },
  });
  return uniqueProductIds.length;
}

async function finalizeShippingReconciliations() {
  const unfinishedJobs = await prisma.merchantSyncJob.count({
    where: { status: { in: ["PENDING", "PROCESSING", "FAILED"] } },
  });
  if (unfinishedJobs > 0) return;

  const reconciledAt = new Date();
  await prisma.merchantShippingDestination.updateMany({
    where: { reconciliationRequestedAt: { not: null } },
    data: {
      reconciliationRequestedAt: null,
      lastReconciledAt: reconciledAt,
      reconciliationError: null,
    },
  });
  await prisma.merchantShippingDestination.updateMany({
    where: {
      removalRequestedAt: { not: null },
      removalCompletedAt: null,
    },
    data: { removalCompletedAt: reconciledAt },
  });
}

export const merchantService = {
  async overview() {
    const [eligible, jobs, statuses, control, outOfStock] = await Promise.all([
      prisma.product.count({
        where: {
          productType: "PHYSICAL",
          requiresShipping: true,
          hasVariants: false,
          isPublished: true,
          isAvailable: true,
        },
      }),
      prisma.merchantSyncJob.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.merchantProductStatus.findMany({
        orderBy: { updatedAt: "desc" },
        take: 500,
      }),
      prisma.merchantSyncControl.findUnique({ where: { id: 1 } }),
      prisma.product.count({
        where: {
          productType: "PHYSICAL",
          requiresShipping: true,
          hasVariants: false,
          OR: [{ stock: 0 }, { isAvailable: false }],
        },
      }),
    ]);
    return {
      enabled: config.GOOGLE_MERCHANT_ENABLED,
      dryRun: config.GOOGLE_MERCHANT_DRY_RUN,
      accountId: config.GOOGLE_MERCHANT_ACCOUNT_ID,
      dataSourceConfigured: Boolean(config.GOOGLE_MERCHANT_DATA_SOURCE_ID),
      connection: config.GOOGLE_MERCHANT_CREDENTIALS_FILE
        ? "configured"
        : "not_configured",
      paused: control?.paused ?? true,
      eligible,
      outOfStock,
      jobs: Object.fromEntries(
        jobs.map((row) => [row.status.toLowerCase(), row._count._all]),
      ),
      products: statuses.map((row) => ({
        offerId: row.offerId,
        status: row.googleStatus,
        destinationStatuses: row.destinationStatuses,
        issues: row.issues,
        fetchedAt: row.fetchedAt,
        expiresAt: row.expiresAt,
      })),
    };
  },
  async listProducts() {
    const products = await prisma.product.findMany({
      where: { productType: "PHYSICAL", requiresShipping: true },
      include: { variantRows: true },
      orderBy: { updatedAt: "desc" },
      take: 500,
    });
    const jobs = await prisma.merchantSyncJob.findMany({
      where: { productId: { in: products.map((product) => product.id) } },
    });
    const status = await prisma.merchantProductStatus.findMany({
      where: { offerId: { in: products.map((product) => product.id) } },
    });
    const destinations = await prisma.merchantShippingDestination.findMany({
      orderBy: { countryCode: "asc" },
    });
    const jobByProduct = new Map(jobs.map((job) => [job.productId, job]));
    const statusByProduct = new Map(status.map((item) => [item.offerId, item]));
    return products.map((product) => ({
      id: product.id,
      title: product.title,
      slug: product.slug,
      eligible: isMerchantEligible(product),
      eligibilityReason: merchantEligibility(product).reason,
      availability: product.stock > 0 ? "in_stock" : "out_of_stock",
      job: jobByProduct.get(product.id) ?? null,
      google: {
        ...(statusByProduct.get(product.id) ?? {}),
        countryStatuses: merchantCountryDiagnostics(
          statusByProduct.get(product.id)?.destinationStatuses,
          destinations,
          Boolean(jobByProduct.get(product.id)?.lastSubmittedAt),
          statusByProduct.get(product.id)?.fetchedAt ?? null,
        ),
      },
    }));
  },
  async enqueue(productId?: string) {
    const products = await prisma.product.findMany({
      where: productId
        ? { id: productId }
        : { productType: "PHYSICAL", requiresShipping: true },
      select: { id: true },
    });
    return enqueueMerchantProductIds(products.map(({ id }) => id));
  },
  async enqueueShippingReconciliation() {
    const [submittedJobs, eligibleProducts] = await Promise.all([
      prisma.merchantSyncJob.findMany({
        where: { lastSubmittedAt: { not: null } },
        select: { productId: true },
      }),
      prisma.product.findMany({
        where: {
          productType: "PHYSICAL",
          requiresShipping: true,
          hasVariants: false,
          isPublished: true,
          isAvailable: true,
        },
        select: { id: true },
      }),
    ]);
    return enqueueMerchantProductIds([
      ...submittedJobs.map(({ productId }) => productId),
      ...eligibleProducts.map(({ id }) => id),
    ]);
  },
  async setPaused(paused: boolean) {
    return prisma.merchantSyncControl.upsert({
      where: { id: 1 },
      create: { id: 1, paused },
      update: { paused },
    });
  },
  async processNext() {
    if (!config.GOOGLE_MERCHANT_ENABLED) return false;
    const control = await prisma.merchantSyncControl.findUnique({
      where: { id: 1 },
    });
    if (control?.paused ?? true) return false;
    await recoverStaleMerchantClaims();
    const jobs = await prisma.$queryRaw<
      Array<{
        id: string;
        productId: string;
        lastSubmittedAt: Date | null;
        attempts: number;
        version: number;
      }>
    >`
      UPDATE merchant_sync_jobs SET status = 'PROCESSING', "lockedAt" = NOW(), "updatedAt" = NOW(), attempts = attempts + 1
      WHERE id = (SELECT id FROM merchant_sync_jobs WHERE status = 'PENDING' AND "availableAt" <= NOW() ORDER BY "availableAt" FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id, "productId", "lastSubmittedAt", attempts, version`;
    const job = jobs[0];
    if (!job) return false;
    try {
      const product = await prisma.product.findUnique({
        where: { id: job.productId },
        include: { variantRows: true },
      });
      if (!product) {
        if (
          job.lastSubmittedAt &&
          config.GOOGLE_MERCHANT_ENABLED &&
          !config.GOOGLE_MERCHANT_DRY_RUN
        )
          await merchantClient().delete(job.productId);
        const deleted = await prisma.merchantSyncJob.deleteMany({
          where: { id: job.id, version: job.version },
        });
        if (!deleted.count) await releaseNewerClaim(job.id, job.version);
        else await finalizeShippingReconciliations();
        return true;
      }
      if (!isMerchantEligible(product)) {
        if (
          job.lastSubmittedAt &&
          config.GOOGLE_MERCHANT_ENABLED &&
          !config.GOOGLE_MERCHANT_DRY_RUN
        )
          await merchantClient().delete(job.productId);
        const saved = await prisma.merchantSyncJob.updateMany({
          where: { id: job.id, version: job.version, status: "PROCESSING" },
          data: {
            status: "SKIPPED",
            lastError: merchantEligibility(product).reason,
            lockedAt: null,
          },
        });
        if (!saved.count) await releaseNewerClaim(job.id, job.version);
        else await finalizeShippingReconciliations();
        return true;
      }
      const destinations = await prisma.merchantShippingDestination.findMany({
        where: {
          enabled: true,
          verifiedAt: { not: null },
          shippingService: { not: null },
          shippingPriceMicros: { not: null },
        },
        orderBy: { countryCode: "asc" },
      });
      const input = toMerchantProduct(product, destinations);
      if (config.GOOGLE_MERCHANT_DRY_RUN) {
        const saved = await prisma.merchantSyncJob.updateMany({
          where: { id: job.id, version: job.version, status: "PROCESSING" },
          data: {
            status: "PENDING",
            lastError: "Dry-run preview only; not submitted to Google",
            lockedAt: null,
            availableAt: new Date(Date.now() + 24 * 3600_000),
          },
        });
        if (!saved.count) await releaseNewerClaim(job.id, job.version);
        logger.info(
          { productId: product.id },
          "[MerchantSync] Dry-run product mapping validated",
        );
        return true;
      }
      if (
        !merchantWriteAllowed(
          config.GOOGLE_MERCHANT_ENABLED,
          config.GOOGLE_MERCHANT_DRY_RUN,
          Boolean(config.GOOGLE_MERCHANT_DATA_SOURCE_ID),
        )
      )
        throw new MerchantApiError(
          400,
          "Merchant writes require a configured API data source",
        );
      await merchantClient().upsert(input);
      await prisma.merchantSyncJob.updateMany({
        where: { id: job.id, status: "PROCESSING" },
        data: { lastSubmittedAt: new Date(), lockedAt: null },
      });
      const saved = await prisma.merchantSyncJob.updateMany({
        where: { id: job.id, version: job.version, status: "PROCESSING" },
        data: { status: "SUBMITTED", lastError: null },
      });
      if (!saved.count)
        await prisma.merchantSyncJob.updateMany({
          where: { id: job.id, version: { gt: job.version } },
          data: { status: "PENDING", availableAt: new Date(), lockedAt: null },
        });
      await finalizeShippingReconciliations();
      return true;
    } catch (error) {
      const retryMs =
        error instanceof MerchantApiError ? error.retryAfterMs : 0;
      const retryable =
        error instanceof MerchantApiError ? error.retryable : true;
      const terminal = !retryable || job.attempts >= 12;
      const backoffMs = merchantRetryDelayMs(job.attempts, retryMs);
      await prisma.merchantSyncJob.updateMany({
        where: { id: job.id, version: job.version, status: "PROCESSING" },
        data: {
          status: terminal ? "FAILED" : "PENDING",
          availableAt: new Date(Date.now() + backoffMs),
          lastError:
            error instanceof Error
              ? error.message.slice(0, 300)
              : "Unknown Merchant API error",
          lockedAt: null,
        },
      });
      await prisma.merchantShippingDestination.updateMany({
        where: { reconciliationRequestedAt: { not: null } },
        data: {
          reconciliationError:
            error instanceof Error
              ? error.message.slice(0, 300)
              : "Unknown Merchant API error",
        },
      });
      await releaseNewerClaim(job.id, job.version);
      logger.warn(
        {
          productId: job.productId,
          attempt: job.attempts,
          status: error instanceof MerchantApiError ? error.status : undefined,
        },
        "[MerchantSync] Job failed; retry scheduled",
      );
      return true;
    }
  },
  async dryRun(productId: string) {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { variantRows: true },
    });
    if (!product) throw new Error("Product not found");
    const eligibility = merchantEligibility(product);
    const destinations = await prisma.merchantShippingDestination.findMany({
      orderBy: { countryCode: "asc" },
    });
    const shippingPreview = previewMerchantShipping(product, destinations);
    const activeDestinations = destinations.filter(
      (destination) =>
        destination.enabled &&
        destination.verifiedAt &&
        destination.shippingService?.trim() &&
        destination.shippingPriceMicros !== null &&
        !destination.removalRequestedAt,
    );
    const blockedShipping = previewMerchantShipping(
      product,
      activeDestinations,
    ).find((shipping) => !shipping.syncable);
    let mappedProduct: MerchantInput | null = null;
    let syncBlockedReason = blockedShipping?.message ?? null;
    if (eligibility.eligible && !blockedShipping) {
      try {
        mappedProduct = toMerchantProduct(product, activeDestinations);
      } catch (error) {
        syncBlockedReason =
          error instanceof Error
            ? error.message
            : "Shipping configuration is invalid";
      }
    }
    return {
      ...eligibility,
      product: mappedProduct,
      shippingPreview,
      syncBlockedReason,
    };
  },
  async listShippingDestinations() {
    const destinations = await prisma.merchantShippingDestination.findMany({
      orderBy: { countryCode: "asc" },
    });
    return destinations.map((destination) => ({
      ...destination,
      shippingPriceMicros: destination.shippingPriceMicros?.toString() ?? null,
      shippingPriceInr: microsToInrShippingPrice(
        destination.shippingPriceMicros,
      ),
    }));
  },
  async saveShippingDestination(input: {
    countryCode: string;
    shippingService: string | null;
    shippingPriceInr: string | null;
    enabled: boolean;
    verified: boolean;
    verifiedByAdminId: string | null;
    verificationNote: string | null;
  }) {
    if (
      input.countryCode === "IN" ||
      !isIso3166Alpha2CountryCode(input.countryCode)
    )
      throw new Error(
        "Enter a real ISO 3166-1 alpha-2 destination code other than IN",
      );
    if (input.enabled && !input.verified)
      throw new Error("An unverified destination cannot be enabled");
    if (
      input.verified &&
      (!input.shippingService?.trim() ||
        input.shippingPriceInr === null ||
        !input.verifiedByAdminId ||
        !input.verificationNote?.trim())
    )
      throw new Error(
        "A verified destination needs a shipping service, INR price, Admin identity, and a market and delivery verification note",
      );
    const existing = await prisma.merchantShippingDestination.findUnique({
      where: { countryCode: input.countryCode },
    });
    if (existing?.removalRequestedAt && !existing.removalCompletedAt) {
      throw new Error(
        "This destination has a removal reconciliation in progress",
      );
    }
    const shippingService = input.shippingService?.trim() || null;
    const shippingPriceMicros =
      input.shippingPriceInr === null
        ? null
        : inrShippingPriceToMicros(input.shippingPriceInr);
    if (input.enabled) {
      const policy = resolveShippingPolicy();
      if (policy.freeFromPaise !== null) {
        throw new Error(
          "Checkout free-shipping threshold is order-level and cannot be represented by a Merchant product shipping attribute",
        );
      }
      const expectedShippingMicros =
        BigInt(
          resolveOrderShipping(true, 0, policy, ["STANDARD"], input.countryCode)
            .shippingPaise,
        ) * 10_000n;
      if (shippingPriceMicros !== expectedShippingMicros) {
        throw new Error(
          `Shipping rate must equal the checkout charge of ${microsToInrShippingPrice(expectedShippingMicros)} INR`,
        );
      }
    }
    const saved = await prisma.merchantShippingDestination.upsert({
      where: { countryCode: input.countryCode },
      create: {
        countryCode: input.countryCode,
        shippingService,
        shippingPriceMicros,
        enabled: input.enabled,
        verifiedAt: input.verified ? new Date() : null,
        verifiedByAdminId: input.verified ? input.verifiedByAdminId : null,
        verificationNote: input.verified
          ? (input.verificationNote?.trim() ?? null)
          : null,
        removalRequestedAt: null,
        removalCompletedAt: null,
        reconciliationRequestedAt:
          input.enabled || existing?.enabled ? new Date() : null,
        reconciliationError: null,
      },
      update: {
        shippingService,
        shippingPriceMicros,
        enabled: input.enabled,
        verifiedAt: input.verified ? new Date() : null,
        verifiedByAdminId: input.verified ? input.verifiedByAdminId : null,
        verificationNote: input.verified
          ? (input.verificationNote?.trim() ?? null)
          : null,
        removalRequestedAt: null,
        removalCompletedAt: null,
        reconciliationRequestedAt:
          input.enabled || existing?.enabled ? new Date() : null,
        reconciliationError: null,
      },
    });
    if (input.enabled || existing?.enabled) {
      await this.enqueueShippingReconciliation();
      await finalizeShippingReconciliations();
    }
    return {
      ...saved,
      shippingPriceMicros: saved.shippingPriceMicros?.toString() ?? null,
      shippingPriceInr: microsToInrShippingPrice(saved.shippingPriceMicros),
    };
  },
  async removeShippingDestination(countryCode: string) {
    const existing = await prisma.merchantShippingDestination.findUnique({
      where: { countryCode },
    });
    if (!existing) return false;
    if (existing.removalRequestedAt && !existing.removalCompletedAt)
      return true;
    await prisma.merchantShippingDestination.update({
      where: { countryCode },
      data: {
        enabled: false,
        removalRequestedAt: new Date(),
        removalCompletedAt: null,
        reconciliationRequestedAt: new Date(),
        reconciliationError: null,
      },
    });
    await this.enqueueShippingReconciliation();
    await finalizeShippingReconciliations();
    return true;
  },
  async refreshStatuses() {
    await merchantClient().validateDataSource();
    let pageToken: string | undefined;
    let total = 0;
    do {
      const page = await merchantClient().listStatuses(pageToken);
      for (const item of page.products ?? []) {
        if (
          item.dataSource &&
          item.dataSource !==
            `accounts/${config.GOOGLE_MERCHANT_ACCOUNT_ID}/dataSources/${config.GOOGLE_MERCHANT_DATA_SOURCE_ID}`
        )
          continue;
        const inputName = item.product?.split("/products/").pop() ?? "";
        let decoded = inputName.includes("~")
          ? inputName
          : Buffer.from(inputName, "base64url").toString("utf8");
        const offerId = decoded.split("~").slice(2).join("~");
        if (!offerId) continue;
        const status = item.productStatus;
        const destinations = status?.destinationStatuses ?? [];
        const values = destinations.map(
          (destination) =>
            `${destination.reportingContext ?? "unknown"}:${destination.disapprovedCountries?.length ? "disapproved" : destination.pendingCountries?.length ? "pending" : destination.approvedCountries?.length ? "approved" : "unknown"}`,
        );
        await prisma.merchantProductStatus.upsert({
          where: { offerId },
          create: {
            offerId,
            googleStatus: values.join(", ") || "unknown",
            destinationStatuses: status?.destinationStatuses
              ? (status.destinationStatuses as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            issues: status?.itemLevelIssues
              ? (status.itemLevelIssues as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            expiresAt: status?.googleExpirationDate
              ? new Date(status.googleExpirationDate)
              : null,
          },
          update: {
            googleStatus: values.join(", ") || "unknown",
            destinationStatuses: status?.destinationStatuses
              ? (status.destinationStatuses as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            issues: status?.itemLevelIssues
              ? (status.itemLevelIssues as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            expiresAt: status?.googleExpirationDate
              ? new Date(status.googleExpirationDate)
              : null,
            fetchedAt: new Date(),
          },
        });
        if (
          status?.googleExpirationDate &&
          new Date(status.googleExpirationDate).getTime() <
            Date.now() + 7 * 86400_000
        ) {
          await prisma.merchantSyncJob.createMany({
            data: [{ productId: offerId }],
            skipDuplicates: true,
          });
          await prisma.merchantSyncJob.updateMany({
            where: { productId: offerId, status: { not: "PROCESSING" } },
            data: {
              status: "PENDING",
              availableAt: new Date(),
              lastError: null,
            },
          });
        }
        total++;
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return total;
  },
  async reconcile() {
    const eligible = await prisma.product.findMany({
      where: {
        productType: "PHYSICAL",
        requiresShipping: true,
        hasVariants: false,
        isPublished: true,
        isAvailable: true,
      },
      select: { id: true },
    });
    if (eligible.length)
      await prisma.merchantSyncJob.createMany({
        data: eligible.map(({ id }) => ({ productId: id })),
        skipDuplicates: true,
      });
    await this.refreshStatuses();
    return eligible.length;
  },
};

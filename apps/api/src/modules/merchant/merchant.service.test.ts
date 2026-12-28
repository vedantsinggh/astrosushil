import { describe, expect, it } from "vitest";
import {
  inrShippingPriceToMicros,
  isIso3166Alpha2CountryCode,
  isMerchantEligible,
  isPublicHttpsUrl,
  merchantEligibility,
  merchantProductInputName,
  merchantRetryDelayMs,
  merchantCountryDiagnostics,
  merchantWriteAllowed,
  microsToInrShippingPrice,
  previewMerchantShipping,
  toMerchantMicros,
  toMerchantProduct,
} from "./merchant.service";

const physical = {
  id: "stable-product-id",
  slug: "herbal-kit",
  title: "Herbal Kit",
  description: "<p>Physical kit</p>",
  shortDescription: null,
  productType: "PHYSICAL",
  requiresShipping: true,
  isPublished: true,
  isAvailable: true,
  stock: 3,
  hasVariants: false,
  mrp: 150000,
  price: 120000,
  gstEnabled: true,
  gstRateBp: 1800,
  gstInclusive: true,
  thumbnailUrl: "https://cdn.astrosushil.com/kit.webp",
  imageUrl: null,
  galleryImages: [
    "https://cdn.astrosushil.com/kit-side.webp",
    "http://invalid.example/no.webp",
  ],
  indiaShipping: "REDUCED",
  metadata: {},
  variantRows: [],
} as const;

describe("Google Merchant product mapping", () => {
  it("converts integer paise to integer micros and rejects invalid input", () => {
    expect(toMerchantMicros(12345)).toBe("123450000");
    expect(() => toMerchantMicros(-1)).toThrow();
    expect(() => toMerchantMicros(1.5)).toThrow();
  });
  it("converts configurable INR shipping rates exactly without floating point rounding", () => {
    expect(inrShippingPriceToMicros("123.45")).toBe(123450000n);
    expect(inrShippingPriceToMicros("0")).toBe(0n);
    expect(microsToInrShippingPrice(123450000n)).toBe("123.45");
    expect(() => inrShippingPriceToMicros("12.345")).toThrow();
    expect(() => inrShippingPriceToMicros("-1")).toThrow();
  });
  it("validates real ISO alpha-2 codes without shipping a hardcoded country list", () => {
    expect(isIso3166Alpha2CountryCode("CA")).toBe(true);
    expect(isIso3166Alpha2CountryCode("GB")).toBe(true);
    expect(isIso3166Alpha2CountryCode("ZZ")).toBe(false);
    expect(isIso3166Alpha2CountryCode("AA")).toBe(false);
    expect(isIso3166Alpha2CountryCode("XK")).toBe(false);
    expect(isIso3166Alpha2CountryCode("AC")).toBe(false);
    expect(isIso3166Alpha2CountryCode("TA")).toBe(false);
    expect(isIso3166Alpha2CountryCode("ca")).toBe(false);
  });
  it("keeps writes disabled unless enabled, live mode and source are all present", () => {
    expect(merchantWriteAllowed(false, false, true)).toBe(false);
    expect(merchantWriteAllowed(true, true, true)).toBe(false);
    expect(merchantWriteAllowed(true, false, false)).toBe(false);
    expect(merchantWriteAllowed(true, false, true)).toBe(true);
  });
  it("uses exponential retry delay and honors capped Retry-After", () => {
    expect(merchantRetryDelayMs(1)).toBe(30_000);
    expect(merchantRetryDelayMs(2)).toBe(60_000);
    expect(merchantRetryDelayMs(3, 90_000)).toBe(90_000);
    expect(merchantRetryDelayMs(3, 99_000_000)).toBe(24 * 3600_000);
  });
  it("uses a stable encoded resource ID for product input deletion", () => {
    expect(merchantProductInputName("offer/123", "42")).toMatch(
      /^accounts\/42\/productInputs\/[A-Za-z0-9_-]+$/,
    );
    expect(
      Buffer.from(
        merchantProductInputName("offer/123", "42").split("/").pop()!,
        "base64url",
      ).toString(),
    ).toBe("en~IN~offer/123");
  });
  it("accepts public HTTPS URLs and rejects local or IP-hosted URLs", () => {
    expect(isPublicHttpsUrl("https://cdn.astrosushil.com/image.webp")).toBe(
      true,
    );
    expect(isPublicHttpsUrl("http://cdn.example.test/image.webp")).toBe(false);
    expect(isPublicHttpsUrl("https://localhost/image.webp")).toBe(false);
    expect(isPublicHttpsUrl("https://127.0.0.1/image.webp")).toBe(false);
    expect(isPublicHttpsUrl("https://10.0.0.2/image.webp")).toBe(false);
    expect(isPublicHttpsUrl("https://cdn.example.test/image.webp")).toBe(false);
  });
  it("includes only published physical products with supported single-item offers", () => {
    expect(isMerchantEligible(physical)).toBe(true);
    expect(
      merchantEligibility({ ...physical, productType: "DIGITAL_ART" }).reason,
    ).toBe("not_physical");
    expect(
      merchantEligibility({ ...physical, requiresShipping: false }).eligible,
    ).toBe(false);
    expect(
      merchantEligibility({ ...physical, isPublished: false }).reason,
    ).toBe("unpublished");
    expect(merchantEligibility({ ...physical, hasVariants: true }).reason).toBe(
      "variants_require_separate_verified_offers",
    );
    expect(
      merchantEligibility({
        ...physical,
        hasVariants: false,
        variantRows: [{ id: "variant-1" }],
      }).reason,
    ).toBe("variants_require_separate_verified_offers");
    expect(
      merchantEligibility({
        ...physical,
        thumbnailUrl: null,
        imageUrl: null,
        galleryImages: [],
      }).reason,
    ).toBe("public_https_image_required");
  });
  it("maps INR, GST-inclusive MRP and valid sale price, shipping, stock and HTTPS images", () => {
    const item = toMerchantProduct(physical);
    expect(item).toMatchObject({
      offerId: "stable-product-id",
      contentLanguage: "en",
      feedLabel: "IN",
    });
    expect(item.productAttributes.price).toEqual({
      amountMicros: "1500000000",
      currencyCode: "INR",
    });
    expect(item.productAttributes.salePrice).toEqual({
      amountMicros: "1200000000",
      currencyCode: "INR",
    });
    expect(item.productAttributes.shipping[0].price.amountMicros).toBe(
      "150000000",
    );
    expect(item.productAttributes.availability).toBe("IN_STOCK");
    expect(item.productAttributes.imageLink).toBe(
      "https://cdn.astrosushil.com/kit.webp",
    );
    expect(item.productAttributes.additionalImageLinks).toEqual([
      "https://cdn.astrosushil.com/kit-side.webp",
    ]);
    expect(item.productAttributes.description).toBe("Physical kit");
  });
  it("maps GST-exclusive customer charge and omits unverified identifiers", () => {
    const item = toMerchantProduct({
      ...physical,
      mrp: 100000,
      price: 80000,
      gstInclusive: false,
      metadata: { gtin: ["12345671"], mpn: "", brand: "" },
    });
    expect(item.productAttributes.price.amountMicros).toBe("1180000000");
    expect(item.productAttributes.salePrice?.amountMicros).toBe("944000000");
    expect(item.productAttributes).not.toHaveProperty("gtins");
    expect(item.productAttributes).not.toHaveProperty("mpn");
    expect(item.productAttributes).not.toHaveProperty("brand");
  });
  it("adds only enabled and verified configured destinations and leaves India shipping unchanged", () => {
    const verifiedAt = new Date("2026-12-28T00:00:00.000Z");
    const item = toMerchantProduct(physical, [
      {
        countryCode: "CA",
        enabled: true,
        verifiedAt,
        shippingService: "Tracked standard",
        shippingPriceMicros: 500000000n,
      },
      {
        countryCode: "GB",
        enabled: false,
        verifiedAt,
        shippingService: "Courier",
        shippingPriceMicros: 100000000n,
      },
      {
        countryCode: "AU",
        enabled: true,
        verifiedAt: null,
        shippingService: "Courier",
        shippingPriceMicros: 100000000n,
      },
      {
        countryCode: "ZZ",
        enabled: true,
        verifiedAt,
        shippingService: "Invalid country",
        shippingPriceMicros: 500000000n,
      },
    ]);
    expect(item.productAttributes.shipping).toEqual([
      {
        country: "IN",
        service: "REDUCED",
        price: { amountMicros: "150000000", currencyCode: "INR" },
      },
      {
        country: "CA",
        service: "Tracked standard",
        price: { amountMicros: "500000000", currencyCode: "INR" },
      },
    ]);
  });
  it("maps the existing India STANDARD, REDUCED, and FREE checkout rules", () => {
    const standard = toMerchantProduct({
      ...physical,
      indiaShipping: "STANDARD",
    });
    const reduced = toMerchantProduct({
      ...physical,
      indiaShipping: "REDUCED",
    });
    const free = toMerchantProduct({ ...physical, indiaShipping: "FREE" });

    expect(standard.productAttributes.shipping[0].price.amountMicros).toBe(
      "500000000",
    );
    expect(reduced.productAttributes.shipping[0].price.amountMicros).toBe(
      "150000000",
    );
    expect(free.productAttributes.shipping[0].price.amountMicros).toBe("0");
  });
  it("rejects international shipping prices that differ from checkout", () => {
    const destination = {
      countryCode: "CA",
      enabled: true,
      verifiedAt: new Date("2026-12-28T00:00:00.000Z"),
      shippingService: "Tracked standard",
      shippingPriceMicros: 250000000n,
    };
    expect(previewMerchantShipping(physical, [destination])).toContainEqual(
      expect.objectContaining({
        countryCode: "CA",
        checkoutPriceInr: "500.00",
        configuredPriceInr: "250.00",
        matchesCheckout: false,
        syncable: false,
      }),
    );
    expect(() => toMerchantProduct(physical, [destination])).toThrow(
      "checkout calculates 500.00 INR",
    );
  });
  it("blocks order-level free thresholds that product shipping cannot represent", () => {
    const previous = process.env.SHOP_SHIPPING_FREE_FROM_PAISE;
    process.env.SHOP_SHIPPING_FREE_FROM_PAISE = "100000";
    try {
      const preview = previewMerchantShipping(physical);
      expect(preview[0]).toMatchObject({
        countryCode: "IN",
        checkoutPriceInr: "0.00",
        syncable: false,
      });
      expect(() => toMerchantProduct(physical)).toThrow(
        "free-shipping threshold depends on the complete order",
      );
    } finally {
      if (previous === undefined)
        delete process.env.SHOP_SHIPPING_FREE_FROM_PAISE;
      else process.env.SHOP_SHIPPING_FREE_FROM_PAISE = previous;
    }
  });
  it("shows country and reporting-context approval without inferring missing status", () => {
    const destinations = [
      { countryCode: "CA", removalRequestedAt: null, removalCompletedAt: null },
      { countryCode: "GB", removalRequestedAt: null, removalCompletedAt: null },
      { countryCode: "AU", removalRequestedAt: null, removalCompletedAt: null },
      {
        countryCode: "NZ",
        removalRequestedAt: new Date(),
        removalCompletedAt: null,
      },
    ];
    const diagnostics = merchantCountryDiagnostics(
      [
        {
          reportingContext: "SHOPPING_ADS",
          approvedCountries: ["CA"],
          pendingCountries: ["GB"],
          disapprovedCountries: ["AU"],
        },
        {
          reportingContext: "FREE_LISTINGS",
          approvedCountries: ["GB"],
        },
      ],
      destinations,
      true,
    );
    expect(diagnostics).toContainEqual({
      countryCode: "CA",
      reportingContext: "SHOPPING_ADS",
      status: "APPROVED",
    });
    expect(diagnostics).toContainEqual({
      countryCode: "GB",
      reportingContext: "FREE_LISTINGS",
      status: "APPROVED",
    });
    expect(diagnostics).toContainEqual({
      countryCode: "NZ",
      reportingContext: "UNKNOWN",
      status: "REMOVAL_PENDING",
    });
    const notSubmitted = merchantCountryDiagnostics(null, destinations, false);
    expect(
      notSubmitted
        .filter(({ countryCode }) => countryCode !== "NZ")
        .every(({ status }) => status === "NOT_SUBMITTED"),
    ).toBe(true);
    expect(
      notSubmitted.find(({ countryCode }) => countryCode === "NZ")?.status,
    ).toBe("REMOVAL_PENDING");
  });
  it("sends zero-stock physical items as out of stock", () => {
    expect(
      toMerchantProduct({ ...physical, stock: 0 }).productAttributes
        .availability,
    ).toBe("OUT_OF_STOCK");
  });
});

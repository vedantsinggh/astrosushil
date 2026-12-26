import { describe, expect, it } from 'vitest';
import { isMerchantEligible, isPublicHttpsUrl, merchantEligibility, merchantProductInputName, merchantRetryDelayMs, merchantWriteAllowed, toMerchantMicros, toMerchantProduct } from './merchant.service';

const physical = {
  id: 'stable-product-id', slug: 'herbal-kit', title: 'Herbal Kit', description: '<p>Physical kit</p>', shortDescription: null,
  productType: 'PHYSICAL', requiresShipping: true, isPublished: true, isAvailable: true, stock: 3, hasVariants: false,
  mrp: 150000, price: 120000, gstEnabled: true, gstRateBp: 1800, gstInclusive: true,
  thumbnailUrl: 'https://cdn.astrosushil.com/kit.webp', imageUrl: null, galleryImages: ['https://cdn.astrosushil.com/kit-side.webp', 'http://invalid.example/no.webp'],
  indiaShipping: 'REDUCED', metadata: {}, variantRows: [],
};

describe('Google Merchant product mapping', () => {
  it('converts integer paise to integer micros and rejects invalid input', () => {
    expect(toMerchantMicros(12345)).toBe('123450000');
    expect(() => toMerchantMicros(-1)).toThrow();
    expect(() => toMerchantMicros(1.5)).toThrow();
  });
  it('keeps writes disabled unless enabled, live mode and source are all present', () => {
    expect(merchantWriteAllowed(false, false, true)).toBe(false);
    expect(merchantWriteAllowed(true, true, true)).toBe(false);
    expect(merchantWriteAllowed(true, false, false)).toBe(false);
    expect(merchantWriteAllowed(true, false, true)).toBe(true);
  });
  it('uses exponential retry delay and honors capped Retry-After', () => {
    expect(merchantRetryDelayMs(1)).toBe(30_000);
    expect(merchantRetryDelayMs(2)).toBe(60_000);
    expect(merchantRetryDelayMs(3, 90_000)).toBe(90_000);
    expect(merchantRetryDelayMs(3, 99_000_000)).toBe(24 * 3600_000);
  });
  it('uses a stable encoded resource ID for product input deletion', () => {
    expect(merchantProductInputName('offer/123', '42')).toMatch(/^accounts\/42\/productInputs\/[A-Za-z0-9_-]+$/);
    expect(Buffer.from(merchantProductInputName('offer/123', '42').split('/').pop()!, 'base64url').toString()).toBe('en~IN~offer/123');
  });
  it('accepts public HTTPS URLs and rejects local or IP-hosted URLs', () => {
    expect(isPublicHttpsUrl('https://cdn.astrosushil.com/image.webp')).toBe(true);
    expect(isPublicHttpsUrl('http://cdn.example.test/image.webp')).toBe(false);
    expect(isPublicHttpsUrl('https://localhost/image.webp')).toBe(false);
    expect(isPublicHttpsUrl('https://127.0.0.1/image.webp')).toBe(false);
    expect(isPublicHttpsUrl('https://10.0.0.2/image.webp')).toBe(false);
    expect(isPublicHttpsUrl('https://cdn.example.test/image.webp')).toBe(false);
  });
  it('includes only published physical products with supported single-item offers', () => {
    expect(isMerchantEligible(physical)).toBe(true);
    expect(merchantEligibility({ ...physical, productType: 'DIGITAL_ART' }).reason).toBe('not_physical');
    expect(merchantEligibility({ ...physical, requiresShipping: false }).eligible).toBe(false);
    expect(merchantEligibility({ ...physical, isPublished: false }).reason).toBe('unpublished');
    expect(merchantEligibility({ ...physical, hasVariants: true }).reason).toBe('variants_require_separate_verified_offers');
    expect(merchantEligibility({ ...physical, hasVariants: false, variantRows: [{ id: 'variant-1' }] }).reason).toBe('variants_require_separate_verified_offers');
    expect(merchantEligibility({ ...physical, thumbnailUrl: null, imageUrl: null, galleryImages: [] }).reason).toBe('public_https_image_required');
  });
  it('maps INR, GST-inclusive MRP and valid sale price, shipping, stock and HTTPS images', () => {
    const item = toMerchantProduct(physical);
    expect(item).toMatchObject({ offerId: 'stable-product-id', contentLanguage: 'en', feedLabel: 'IN' });
    expect(item.productAttributes.price).toEqual({ amountMicros: '1500000000', currencyCode: 'INR' });
    expect(item.productAttributes.salePrice).toEqual({ amountMicros: '1200000000', currencyCode: 'INR' });
    expect(item.productAttributes.shipping[0].price.amountMicros).toBe('150000000');
    expect(item.productAttributes.availability).toBe('IN_STOCK');
    expect(item.productAttributes.imageLink).toBe('https://cdn.astrosushil.com/kit.webp');
    expect(item.productAttributes.additionalImageLinks).toEqual(['https://cdn.astrosushil.com/kit-side.webp']);
    expect(item.productAttributes.description).toBe('Physical kit');
  });
  it('maps GST-exclusive customer charge and omits unverified identifiers', () => {
    const item = toMerchantProduct({ ...physical, mrp: 100000, price: 80000, gstInclusive: false, metadata: { gtin: ['12345671'], mpn: '', brand: '' } });
    expect(item.productAttributes.price.amountMicros).toBe('1180000000');
    expect(item.productAttributes.salePrice?.amountMicros).toBe('944000000');
    expect(item.productAttributes).not.toHaveProperty('gtins');
    expect(item.productAttributes).not.toHaveProperty('mpn');
    expect(item.productAttributes).not.toHaveProperty('brand');
  });
  it('sends zero-stock physical items as out of stock', () => {
    expect(toMerchantProduct({ ...physical, stock: 0 }).productAttributes.availability).toBe('OUT_OF_STOCK');
  });
});

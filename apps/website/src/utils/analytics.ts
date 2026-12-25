type PurchaseEvent = {
  orderId: string | number;
  amount: number;
  productId?: string | number;
  productName?: string;
};

export type DataLayer = Array<Record<string, unknown> | unknown[]>;

declare global {
  interface Window {
    dataLayer?: DataLayer;
  }
}

export function trackPurchase({ orderId, amount, productId, productName }: PurchaseEvent): void {
  if (sessionStorage.getItem(`purchase_${orderId}`)) return;
  window.dataLayer ??= [];
  window.dataLayer.push({
    event: 'purchase',
    ecommerce: {
      transaction_id: String(orderId),
      value: Number(amount),
      currency: 'INR',
      items: [
        {
          item_id: String(productId || orderId),
          item_name: String(productName || 'Astro Sushil Service'),
          price: Number(amount),
          quantity: 1,
        },
      ],
    },
  });

  const pixelIds = [
    process.env.NEXT_PUBLIC_META_PIXEL_ID_PRIMARY,
    process.env.NEXT_PUBLIC_META_PIXEL_ID_SECONDARY,
  ].filter((id): id is string => Boolean(id));

  for (const pixelId of pixelIds) {
    window.fbq?.('trackSingle', pixelId, 'Purchase', {
      value: Number(amount),
      currency: 'INR',
      content_ids: productId ? [String(productId)] : [String(orderId)],
      content_name: productName || 'Astro Sushil Service',
      content_type: 'product',
    });
  }

  sessionStorage.setItem(`purchase_${orderId}`, 'true');
}

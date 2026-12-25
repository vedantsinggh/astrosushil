type ViteImportMeta = ImportMeta & { env?: Record<string, string | undefined> };

export const CHECKOUT_OTP_ENABLED = (import.meta as ViteImportMeta).env?.VITE_CHECKOUT_OTP_ENABLED === 'true';

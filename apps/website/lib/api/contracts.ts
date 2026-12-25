export type ApiError = {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
};

export type ApiEnvelope<T> = {
  data?: T;
  message?: string;
  success?: boolean;
} & Partial<ApiError>;

export type SeoPage = {
  metaTitle?: string | null;
  metaDescription?: string | null;
  metaKeywords?: string | null;
  canonicalUrl?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  twitterTitle?: string | null;
  twitterDescription?: string | null;
  image?: { url?: string | null } | null;
  twitterImage?: string | null;
};

export type BlogSummary = {
  id: string;
  slug: string;
  title: string;
  excerpt?: string | null;
  content?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  image?: { url?: string | null } | null;
  thumbnail?: { url?: string | null } | null;
  category?: string | null;
  shortDescription?: string | null;
  seo?: { metaTitle?: string | null; metaDescription?: string | null; keywords?: string[] | null } | null;
};

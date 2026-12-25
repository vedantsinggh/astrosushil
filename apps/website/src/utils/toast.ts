import toast from 'react-hot-toast';

type ErrorResponse = { data?: { error?: { message?: unknown } | string; message?: unknown } | string };
type ErrorLike = { response?: ErrorResponse; message?: unknown };

export function extractErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  const errorLike = (error && typeof error === 'object' ? error : {}) as ErrorLike;
  const errorData = errorLike.response?.data;
  if (typeof errorData === 'string') return errorData;
  const nested = typeof errorData?.error === 'object' ? errorData.error?.message : errorData?.error;
  const message = nested || errorData?.message || errorLike.message || fallback;
  return typeof message === 'string' ? message : fallback;
}

export function showSuccess(response: { data?: { message?: unknown } } | null | undefined): void {
  const message = response?.data?.message;
  if (typeof message === 'string' && message) toast.success(message);
}

export function showError(error: unknown): void {
  const message = extractErrorMessage(error, '');
  if (message) toast.error(message);
}

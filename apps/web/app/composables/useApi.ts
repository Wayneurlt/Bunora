import { FetchError } from 'ofetch';

export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
}

/** Normalises any thrown value into the API's error shape. */
export function toApiError(e: unknown): ApiErrorBody {
  if (e instanceof FetchError) {
    const data = e.data as Partial<ApiErrorBody> | undefined;
    if (data && typeof data === 'object' && data.message) {
      return { statusCode: e.statusCode ?? 500, code: data.code ?? 'ERROR', message: data.message, fieldErrors: data.fieldErrors };
    }
    if (!e.statusCode) return { statusCode: 0, code: 'NETWORK', message: 'Cannot reach the Bunora server. Check your connection and try again.' };
    return { statusCode: e.statusCode, code: 'ERROR', message: e.statusMessage || 'Request failed.' };
  }
  return { statusCode: 500, code: 'ERROR', message: e instanceof Error ? e.message : 'Something went wrong.' };
}

/**
 * Typed fetch client for the Bunora API. Sends the CSRF header on every request,
 * and on an expired session clears local state and returns to the sign-in page.
 */
export function useApi() {
  const nuxtApp = useNuxtApp();
  return $fetch.create({
    baseURL: '/api',
    credentials: 'include',
    headers: { 'X-Bunora-Request': '1' },
    async onResponseError({ response }) {
      const code = (response._data as ApiErrorBody | undefined)?.code;
      if (response.status === 401 && code !== 'INVALID_CREDENTIALS') {
        await nuxtApp.runWithContext(async () => {
          const session = useSessionStore();
          session.clear();
          const route = useRoute();
          if (!route.meta.public) await navigateTo({ path: '/login', query: { redirect: route.fullPath } });
        });
      }
      if (response.status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') {
        await nuxtApp.runWithContext(() => navigateTo('/change-password'));
      }
    },
  });
}

/** Shows a server error as a toast and returns its field errors for forms. */
export function useApiErrorToast() {
  const toast = useToast();
  return (e: unknown, title = 'Could not save') => {
    const err = toApiError(e);
    toast.add({ title, description: err.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return err;
  };
}

// ./lib/responseError.ts

/**
 * The `error` message from a failed `/api` JSON response, or `fallback` when
 * the body has none (or isn't JSON).
 */
export async function responseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  } catch {
    // Not JSON: use the fallback.
  }
  return fallback;
}

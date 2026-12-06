export class ApiError extends Error {
  constructor(code, status, message, retryAfter = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/**
 * Sends POST /api/analyze with a 15-second timeout.
 * This is the ONLY module in the frontend that calls /api/analyze.
 */
export async function analyzeRequest(text, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError('CLIENT_TIMEOUT', 504, 'Request timed out after 15 seconds.');
    }
    throw new ApiError('NETWORK_ERROR', 0, 'Network unavailable.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let code = 'API_ERROR';
    let message = `Request failed with status ${response.status}.`;
    try {
      const payload = await response.json();
      if (payload?.error?.code) code = payload.error.code;
      if (payload?.error?.message) message = payload.error.message;
    } catch {
      // ignore non-JSON error body
    }
    const retryAfter = Number(response.headers.get('Retry-After') || 0);
    throw new ApiError(code, response.status, message, retryAfter);
  }

  return response.json();
}


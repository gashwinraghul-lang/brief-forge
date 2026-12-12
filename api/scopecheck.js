import contract from './_lib/contract.js';
import { checkRateLimit } from './_lib/rateLimit.js';
import { callLLM, LLMError } from './_lib/llm.js';
import { normalizeText } from './_lib/validate.js';

const SCOPE_INSTRUCTION =
  'You receive a JSON object with confirmed (a list of agreed items, each with item and quote) and later (a client follow-up message). ' +
  'Split later into separate requests, one per clause, and copy each clause exactly as written in later, including its words and punctuation. ' +
  'For each clause, set status to: "agreed" if a confirmed item already covers it, "change" if it modifies a confirmed item, or "new" if it is not in the confirmed list. ' +
  'For agreed and change, set matchedTo to the name of the confirmed item. Use an empty string for new. ' +
  'Never guess. ' +
  'Output only a JSON object with one key, items, which is an array of objects with fields clause, status and matchedTo.';

function sendJson(res, status, payload, extraHeaders = {}) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, String(v));
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

function sendError(res, status, code, message, extraHeaders = {}) {
  sendJson(res, status, { error: { code, message } }, extraHeaders);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Only POST requests are allowed.');
  }

  const body = req.body || {};
  const later = typeof body.later === 'string' ? body.later.trim() : '';
  const confirmed = Array.isArray(body.confirmed)
    ? body.confirmed
        .filter((c) => c && typeof c.item === 'string')
        .map((c) => ({ item: String(c.item), quote: String(c.quote || '') }))
        .slice(0, 30)
    : [];

  if (!later) {
    return sendError(res, 400, 'INVALID_INPUT', 'Field "later" must be a non-empty string.');
  }
  if (later.length > contract.MAX_INPUT_CHARS) {
    return sendError(res, 413, 'TOO_LONG', `Message exceeds ${contract.MAX_INPUT_CHARS} characters.`);
  }

  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return sendError(
      res,
      429,
      'RATE_LIMITED',
      `Too many requests. Please wait ${rate.retryAfterSeconds} seconds.`,
      { 'Retry-After': rate.retryAfterSeconds }
    );
  }

  try {
    const payload = JSON.stringify({ confirmed, later });
    const raw = await callLLM(payload, SCOPE_INSTRUCTION);
    const normalizedLater = normalizeText(later);
    const newItems = [];
    const matchedItems = [];

    for (const it of Array.isArray(raw.items) ? raw.items : []) {
      const clause = String(it?.clause || '').trim();
      const status = String(it?.status || '').toLowerCase();
      if (!clause || !normalizedLater.includes(normalizeText(clause))) continue; // quote check

      if (status === 'new') {
        newItems.push({ clause });
      } else if (status === 'agreed' || status === 'change') {
        matchedItems.push({ clause, matchedTo: String(it.matchedTo || '') });
      }
    }

    return sendJson(res, 200, { newItems, matchedItems });
  } catch (err) {
    if (err instanceof LLMError) {
      return sendError(res, err.status, err.code, err.message, err.retryAfter ? { 'Retry-After': err.retryAfter } : {});
    }
    return sendError(res, 500, 'INTERNAL', 'An unexpected error occurred.');
  }
}
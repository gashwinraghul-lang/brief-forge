import contract from './_lib/contract.js';
import { checkRateLimit } from './_lib/rateLimit.js';
import { callLLM, LLMError } from './_lib/llm.js';
import { normalizeText } from './_lib/validate.js';

const CLARIFY_INSTRUCTION =
  'You receive a JSON object with open_decisions (a list of decision names) and client_reply (the client\'s written answer). ' +
  'For each open decision that the client_reply clearly answers, return one answer. ' +
  'The quote must be the shortest exact phrase from client_reply that answers the decision, at most 12 words, copied word for word. ' +
  'Never guess or infer. If the reply does not answer a decision, leave it out. ' +
  'Output only a JSON object with one key, answers, which is an array of objects with fields decision (exactly as listed in open_decisions) and quote.';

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
  const reply = typeof body.reply === 'string' ? body.reply.trim() : '';
  const openDecisions = Array.isArray(body.openDecisions)
    ? body.openDecisions.filter((d) => typeof d === 'string' && d.trim()).slice(0, 20)
    : [];

  if (!reply) {
    return sendError(res, 400, 'INVALID_INPUT', 'Field "reply" must be a non-empty string.');
  }
  if (openDecisions.length === 0) {
    return sendError(res, 400, 'INVALID_INPUT', 'Field "openDecisions" must be a non-empty list.');
  }
  if (reply.length > contract.MAX_INPUT_CHARS) {
    return sendError(res, 413, 'TOO_LONG', `Reply exceeds ${contract.MAX_INPUT_CHARS} characters.`);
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
    const payload = JSON.stringify({ open_decisions: openDecisions, client_reply: reply });
    const raw = await callLLM(payload, CLARIFY_INSTRUCTION);
    const normalizedReply = normalizeText(reply);

    const answers = [];
    for (const a of Array.isArray(raw.answers) ? raw.answers : []) {
      const decision = String(a?.decision || '').trim();
      const quote = String(a?.quote || '').trim();
      const match = openDecisions.find((d) => d.toLowerCase() === decision.toLowerCase());
      if (!match || !quote) continue;
      if (!normalizedReply.includes(normalizeText(quote))) continue; // quote check
      if (answers.some((x) => x.decision === match)) continue;
      answers.push({ decision: match, quote });
    }

    return sendJson(res, 200, { answers });
  } catch (err) {
    if (err instanceof LLMError) {
      return sendError(
        res,
        err.status,
        err.code,
        err.message,
        err.retryAfter ? { 'Retry-After': err.retryAfter } : {}
      );
    }
    return sendError(res, 500, 'INTERNAL', 'An unexpected error occurred.');
  }
}
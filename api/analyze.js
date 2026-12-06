import contract from './_lib/contract.js';
import { checkRateLimit } from './_lib/rateLimit.js';
import { callLLM, DEFAULT_SYSTEM_INSTRUCTION, LLMError } from './_lib/llm.js';
import { validateAnalysis } from './_lib/validate.js';

function sendJson(res, status, payload, extraHeaders = {}) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, String(v));
  }
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

function sendError(res, status, code, message, extraHeaders = {}) {
  sendJson(res, status, { error: { code, message } }, extraHeaders);
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return String(forwarded[0]).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

async function parseJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

export default async function handler(req, res) {
  const start = Date.now();
  let finalStatus = 500;

  try {
    if (req.method !== 'POST') {
      finalStatus = 405;
      return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Only POST requests are allowed.', {
        Allow: 'POST',
      });
    }

    let body;
    try {
      body = await parseJsonBody(req);
    } catch {
      finalStatus = 400;
      return sendError(res, 400, 'INVALID_INPUT', 'Request body must be valid JSON.');
    }

    const text = body?.text;
    if (typeof text !== 'string' || text.trim().length === 0) {
      finalStatus = 400;
      return sendError(res, 400, 'INVALID_INPUT', 'Field "text" must be a non-empty string.');
    }

    if (text.length > contract.MAX_INPUT_CHARS) {
      finalStatus = 413;
      return sendError(
        res,
        413,
        'TOO_LONG',
        `Input exceeds maximum length of ${contract.MAX_INPUT_CHARS} characters.`
      );
    }

    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      finalStatus = 429;
      return sendError(
        res,
        429,
        'RATE_LIMITED',
        `Too many requests. Please wait ${rate.retryAfterSeconds} seconds.`,
        { 'Retry-After': rate.retryAfterSeconds }
      );
    }

    const rawAiResult = await callLLM(text, DEFAULT_SYSTEM_INSTRUCTION);
    rawAiResult.original = text;
    const validated = validateAnalysis(rawAiResult, text);
    validated.meta.source = 'ai';

    finalStatus = 200;
    return sendJson(res, 200, validated);
  } catch (err) {
    if (err instanceof LLMError) {
      finalStatus = err.status;
      const headers = err.retryAfter ? { 'Retry-After': err.retryAfter } : {};
      return sendError(res, err.status, err.code, err.message, headers);
    }
    finalStatus = 500;
    return sendError(res, 500, 'INTERNAL', 'An unexpected internal error occurred.');
  } finally {
    const durationMs = Date.now() - start;
    console.log(`[analyze] status=${finalStatus} duration=${durationMs}ms`);
  }
}


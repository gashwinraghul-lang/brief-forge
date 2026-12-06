export class LLMError extends Error {
  constructor(code, status, message, retryAfter = null) {
    super(message);
    this.name = 'LLMError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export const DEFAULT_SYSTEM_INSTRUCTION =
  'Extract only what the text states. Do not infer, guess or add requirements. ' +
  'For every confirmed and unclear item, copy the exact phrase from the text as the quote. ' +
  'If something is not stated, put it in missing, never in confirmed. ' +
  'Output only a single JSON object with these keys: original, confirmed, unclear, missing, vague_terms, checklist, questions. ' +
  'Use the exact field names and types from the API contract. Example: input "We need a website for our startup, ASAP." gives confirmed: [{"item": "website for our startup", "quote": "We need a website for our startup", "category": "deliverable"}], unclear: [{"item": "deadline", "quote": "ASAP", "why": "No date given", "question": "What is the exact deadline?"}], missing: [{"decision": "target audience", "why_it_matters": "Shapes content", "question": "Who is the site for?", "blocker_rank": 2}]. Always list in missing at least these decisions that are not stated: target audience, features, content owner, deadline, budget. For each missing decision, add one matching question to questions.';
const JSON_MODE_SUFFIX =
  'Respond only with a single JSON object matching the schema. The word JSON is required by the output format.';

const ARRAY_KEYS = ['confirmed', 'unclear', 'missing', 'vague_terms', 'checklist', 'questions'];

function normalizeAndValidateShape(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LLMError('BAD_SHAPE', 502, 'AI service returned a non-object JSON payload.');
  }

  const normalized = { ...parsed };

  if (normalized.original === undefined || normalized.original === null) {
    normalized.original = '';
  } else if (typeof normalized.original !== 'string') {
    throw new LLMError('BAD_SHAPE', 502, 'AI service returned invalid type for "original".');
  }

  for (const key of ARRAY_KEYS) {
    if (normalized[key] === undefined || normalized[key] === null) {
      normalized[key] = [];
    } else if (!Array.isArray(normalized[key])) {
      throw new LLMError('BAD_SHAPE', 502, `AI service returned invalid type for "${key}".`);
    }
  }

  return normalized;
}

async function fetchOnce(text, systemInstruction, apiKey, model) {
  const url = 'https://api.groq.com/openai/v1/chat/completions';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  const fullSystemPrompt = `${systemInstruction || DEFAULT_SYSTEM_INSTRUCTION}\n${JSON_MODE_SUFFIX}`;

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
            body: JSON.stringify({
        model,
        max_tokens: 4000,
        reasoning_effort: 'low',
        messages: [
          { role: 'system', content: fullSystemPrompt },
          { role: 'user', content: text },
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new LLMError('AI_TIMEOUT', 504, 'AI analysis timed out after 12 seconds.');
    }
    throw new LLMError('AI_UPSTREAM', 502, 'Could not reach the AI service.');
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 429) {
    throw new LLMError('RATE_LIMITED', 429, 'AI rate limit exceeded. Please try again shortly.', 30);
  }

  if (!response.ok) {
    throw new LLMError('AI_UPSTREAM', 502, `AI service returned status ${response.status}.`);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new LLMError('AI_BAD_RESPONSE', 502, 'AI service returned invalid JSON envelope.');
  }

  const rawText = data?.choices?.[0]?.message?.content;
  console.log('RAW_LLM_OUTPUT:', String(rawText).slice(0, 1500));
  if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
    throw new LLMError('EMPTY_RESPONSE', 502, 'AI service returned an empty response.');
  }

  const parsed = JSON.parse(rawText);
  return normalizeAndValidateShape(parsed);
}

/**
 * Call Groq OpenAI-compatible chat completions API with JSON object mode,
 * 12s timeout, shape validation, and 1 retry on JSON/shape/empty failures.
 */
export async function callLLM(text, systemInstruction = DEFAULT_SYSTEM_INSTRUCTION) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your_groq_key_here') {
    throw new LLMError('AI_NOT_CONFIGURED', 503, 'AI service is not configured on the server.');
  }

  const model = (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim() || 'openai/gpt-oss-20b';

  try {
    return await fetchOnce(text, systemInstruction, apiKey, model);
  } catch (err) {
    const shouldRetry =
      err instanceof SyntaxError ||
      err?.code === 'EMPTY_RESPONSE' ||
      err?.code === 'BAD_SHAPE';

    if (shouldRetry) {
      try {
        return await fetchOnce(text, systemInstruction, apiKey, model);
      } catch (retryErr) {
        if (retryErr instanceof LLMError && retryErr.code !== 'EMPTY_RESPONSE' && retryErr.code !== 'BAD_SHAPE') {
          throw retryErr;
        }
        throw new LLMError('AI_BAD_RESPONSE', 502, 'AI service returned unusable output.');
      }
    }

    if (err instanceof LLMError) throw err;
    throw new LLMError('AI_BAD_RESPONSE', 502, 'AI service returned unusable output.');
  }
}


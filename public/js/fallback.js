let cachedContract = null;

const DEFAULT_CONTRACT = {
  MAX_INPUT_CHARS: 4000,
  VAGUE_TERMS: [
    {
      term: 'modern',
      explanation: 'Subjective aesthetic term; could mean minimalist SaaS, bold editorial, or dark mode.',
      question: "Can you share 2–3 websites whose look and feel you consider 'modern'?",
    },
    {
      term: 'simple',
      explanation: "Unclear whether 'simple' refers to visual design, reduced feature scope, or ease of maintenance.",
      question: "When you say 'simple', do you mean minimal visual layout, fewer features, or a single-page site?",
    },
    {
      term: 'quick',
      explanation: 'Gives no concrete timeline or target launch date.',
      question: 'What exact date or week do you need this launched by?',
    },
    {
      term: 'quickly',
      explanation: 'Gives no concrete timeline or target launch date.',
      question: 'What exact date or week do you need this launched by?',
    },
    {
      term: 'asap',
      explanation: "'ASAP' is not a calendar date and hides whether there is a hard external deadline.",
      question: "Is there a specific event or hard deadline driving the 'ASAP' timeline?",
    },
    {
      term: 'clean',
      explanation: 'Subjective visual preference without concrete layout or typography references.',
      question: "What existing sites or brand materials capture the 'clean' look you have in mind?",
    },
    {
      term: 'user-friendly',
      explanation: "Every product aims to be user-friendly; this doesn't specify key user flows or accessibility needs.",
      question: 'Which top 2–3 actions must visitors be able to complete effortlessly?',
    },
    {
      term: 'soon',
      explanation: 'Open-ended timeframe; could mean days, weeks, or next quarter.',
      question: 'What target launch date should we plan around?',
    },
  ],
  DECISIONS: [],
};

export async function loadContract() {
  if (cachedContract) return cachedContract;
  try {
    const res = await fetch('/shared/contract.json');
    if (res.ok) {
      cachedContract = await res.json();
      return cachedContract;
    }
  } catch {
    // Fallback to inline default if offline/file://
  }
  cachedContract = DEFAULT_CONTRACT;
  return cachedContract;
}

const DELIVERABLE_RE = /\b(website|web\s*app|mobile\s*app|landing\s*page|ecommerce|e-commerce|store|shop|blog|portfolio|dashboard|portal|redesign|cms|logo|brand\s*identity|newsletter|booking\s*system|contact\s*form|checkout)\b/i;
const NUMBER_RE = /\b\d+\s*(pages?|screens?|sections?|weeks?|months?|days?|hours?|users?|items?|products?)\b/i;
const DATE_RE = /\b(january|february|march|april|may|june|july|august|september|october|november|december|q[1-4]|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(\/\d{2,4})?)\b/i;
const PRICE_RE = /(\$|€|£|₹)\s?\d+[\d,.]*k?|\b\d+[\d,.]*\s*(usd|eur|gbp|inr|dollars?|euros?)\b/i;
const TOOL_RE = /\b(wordpress|webflow|shopify|squarespace|wix|react|next\.?js|vue|figma|stripe|vercel|netlify|aws|hubspot|notion|mailchimp|google\s*analytics|airtable)\b/i;

function splitSentencesWithOffsets(text) {
  const results = [];
  const regex = /[^.!?\n]+[.!?]?/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leadingSpaces = raw.indexOf(trimmed);
    const start = match.index + leadingSpaces;
    const end = start + trimmed.length;
    results.push({ text: trimmed, start, end });
  }
  return results;
}

function classifyCategory(sentence) {
  if (DATE_RE.test(sentence)) return 'date';
  if (PRICE_RE.test(sentence)) return 'constraint';
  if (/\b(we will provide|client will|i will|our team will|copywriter|provided by)\b/i.test(sentence)) {
    return 'responsibility';
  }
  if (/\b(copy|content|photos|images|assets|logo)\b/i.test(sentence)) return 'content';
  if (/\b(form|login|auth|payment|search|blog|cms|booking|dashboard|analytics)\b/i.test(sentence)) {
    return 'feature';
  }
  return 'deliverable';
}

function deriveQuestionTag(rank) {
  if (rank <= 2) return 'Blocks start';
  if (rank === 3) return 'Blocks estimate';
  return 'Nice to know';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Rule-based offline analyzer running entirely in the browser.
 */
export async function analyzeFallback(rawText) {
  const contract = await loadContract();
  const original = String(rawText || '');
  const lower = original.toLowerCase();

  const sentences = splitSentencesWithOffsets(original);
  const confirmed = [];
  const unclear = [];
  const vague_terms = [];

  for (const s of sentences) {
    const hasConcrete =
      DELIVERABLE_RE.test(s.text) ||
      NUMBER_RE.test(s.text) ||
      DATE_RE.test(s.text) ||
      PRICE_RE.test(s.text) ||
      TOOL_RE.test(s.text);

    if (hasConcrete) {
      confirmed.push({
        id: `c${confirmed.length + 1}`,
        item: s.text,
        quote: s.text,
        category: classifyCategory(s.text),
        start: s.start,
        end: s.end,
      });
    }
  }

  // Flag vague terms from shared/contract.json
  for (const vt of contract.VAGUE_TERMS || []) {
    const re = new RegExp(`\\b${escapeRegExp(vt.term)}\\b`, 'gi');
    let match;
    while ((match = re.exec(original)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      const term = original.slice(start, end);

      vague_terms.push({
        term,
        start,
        end,
        explanation: vt.explanation,
        question: vt.question,
      });

      unclear.push({
        id: `u${unclear.length + 1}`,
        item: `Vague term: "${term}"`,
        quote: term,
        why: vt.explanation,
        question: vt.question,
        start,
        end,
      });
    }
  }

  vague_terms.sort((a, b) => a.start - b.start);

  // Check decisions from shared/contract.json
  const missing = [];
  for (const dec of contract.DECISIONS || []) {
    const keywords = dec.keywords || [];
    const found = keywords.some((kw) => lower.includes(kw.toLowerCase()));
    if (!found) {
      missing.push({
        id: `m${missing.length + 1}`,
        decision: dec.decision,
        why_it_matters: dec.why_it_matters,
        question: dec.question,
        blocker_rank: dec.blocker_rank,
      });
    }
  }

  const checklist = confirmed.map((c) => c.item);

  const rawQuestions = [
    ...missing.map((m) => ({
      text: m.question,
      blocker_rank: m.blocker_rank,
      tag: deriveQuestionTag(m.blocker_rank),
    })),
    ...unclear.map((u) => ({
      text: u.question,
      blocker_rank: 3,
      tag: deriveQuestionTag(3),
    })),
  ];

  // Deduplicate questions by text
  const seenQ = new Set();
  const questions = rawQuestions
    .filter((q) => {
      const key = q.text.toLowerCase();
      if (seenQ.has(key)) return false;
      seenQ.add(key);
      return true;
    })
    .sort((a, b) => a.blocker_rank - b.blocker_rank);

  return {
    original,
    confirmed,
    unclear,
    missing,
    vague_terms,
    checklist,
    questions,
    meta: {
      source: 'fallback',
      validation: { demoted: 0, dropped: 0 },
    },
  };
}


import contract from './contract.js';

const VALID_CATEGORIES = new Set([
  'deliverable',
  'feature',
  'content',
  'date',
  'constraint',
  'responsibility',
]);

/**
 * Normalise text for quote verification:
 * - convert curly quotes to straight quotes
 * - collapse whitespace to single spaces
 * - lowercase and trim
 */
export function normalizeText(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Build a normalised string alongside a map from each normalised character index
 * back to the corresponding character index in the original string.
 */
function buildNormalizedIndexMap(original) {
  let norm = '';
  const map = [];
  let inWhitespace = true; // trim leading whitespace

  for (let i = 0; i < original.length; i++) {
    let ch = original[i];
    if (/[\u2018\u2019\u201A\u201B]/.test(ch)) ch = "'";
    else if (/[\u201C\u201D\u201E\u201F]/.test(ch)) ch = '"';

    if (/\s/.test(ch)) {
      if (!inWhitespace) {
        norm += ' ';
        map.push(i);
        inWhitespace = true;
      }
    } else {
      norm += ch.toLowerCase();
      map.push(i);
      inWhitespace = false;
    }
  }

  // Trim trailing space if any
  if (norm.endsWith(' ')) {
    norm = norm.slice(0, -1);
    map.pop();
  }

  return { norm, map };
}

/**
 * Find [start, end] character offsets of `needle` inside `original` text.
 * Uses exact match first, then case-insensitive, then normalised-with-index-map.
 */
export function findSpanInOriginal(original, needle, fromIndex = 0) {
  if (!original || !needle || typeof needle !== 'string') {
    return { start: -1, end: -1 };
  }

  const trimmed = needle.trim();
  if (!trimmed) return { start: -1, end: -1 };

  const exactIdx = original.indexOf(trimmed, fromIndex);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + trimmed.length };
  }

  const lowerOrig = original.toLowerCase();
  const lowerNeedle = trimmed.toLowerCase();
  const ciIdx = lowerOrig.indexOf(lowerNeedle, fromIndex);
  if (ciIdx !== -1) {
    return { start: ciIdx, end: ciIdx + trimmed.length };
  }

  const normNeedle = normalizeText(trimmed);
  if (!normNeedle) return { start: -1, end: -1 };

  const { norm, map } = buildNormalizedIndexMap(original);
  const normIdx = norm.indexOf(normNeedle);
  if (normIdx === -1) return { start: -1, end: -1 };

  const start = map[normIdx];
  const lastNormIdx = normIdx + normNeedle.length - 1;
  const end = (map[lastNormIdx] ?? start) + 1;
  return { start, end };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findWordSpanInOriginal(original, term, fromIndex = 0) {
  if (!original || !term) return { start: -1, end: -1 };
  const escaped = escapeRegExp(term.trim());
  if (!escaped) return { start: -1, end: -1 };

  const regex = new RegExp(`\\b${escaped}\\b`, 'i');
  const slice = original.slice(fromIndex);
  const match = regex.exec(slice);
  if (match) {
    const start = fromIndex + match.index;
    return { start, end: start + match[0].length };
  }
  return findSpanInOriginal(original, term, fromIndex);
}

export function deriveQuestionTag(rank) {
  if (rank <= 2) return 'Blocks start';
  if (rank === 3) return 'Blocks estimate';
  return 'Nice to know';
}

function clampRank(rank) {
  const n = Number(rank);
  if (!Number.isFinite(n)) return 3;
  return Math.min(5, Math.max(1, Math.round(n)));
}

function checklistMatchesConfirmed(line, confirmedList) {
  const normLine = normalizeText(line);
  if (!normLine) return false;

  const lineWords = new Set(normLine.split(/[^a-z0-9]+/).filter((w) => w.length > 2));

  return confirmedList.some((c) => {
    const normItem = normalizeText(c.item);
    const normQuote = normalizeText(c.quote);
    if (!normItem && !normQuote) return false;
    if (normItem.includes(normLine) || normLine.includes(normItem)) return true;
    if (normQuote && (normQuote.includes(normLine) || normLine.includes(normQuote))) return true;

    const itemWords = new Set(
      `${normItem} ${normQuote}`.split(/[^a-z0-9]+/).filter((w) => w.length > 2)
    );
    if (lineWords.size === 0 || itemWords.size === 0) return false;

    let overlap = 0;
    for (const w of lineWords) {
      if (itemWords.has(w)) overlap++;
    }
    return overlap / lineWords.size >= 0.4;
  });
}

/**
 * Enforce quote verification, compute positions, filter checklist, sort questions,
 * and assign stable IDs.
 */
export function validateAnalysis(raw, originalText) {
  const original = typeof originalText === 'string' ? originalText : '';
  const normOriginal = normalizeText(original);

  let demoted = 0;
  let dropped = 0;

  const rawConfirmed = Array.isArray(raw?.confirmed) ? raw.confirmed : [];
  const rawUnclear = Array.isArray(raw?.unclear) ? raw.unclear : [];
  const rawMissing = Array.isArray(raw?.missing) ? raw.missing : [];
  const rawVague = Array.isArray(raw?.vague_terms) ? raw.vague_terms : [];
  const rawChecklist = Array.isArray(raw?.checklist) ? raw.checklist : [];
  const rawQuestions = Array.isArray(raw?.questions) ? raw.questions : [];

  const confirmed = [];
  const demotedToUnclear = [];

  for (const entry of rawConfirmed) {
    if (!entry || typeof entry !== 'object') continue;
    const item = String(entry.item || '').trim();
    const quote = String(entry.quote || '').trim();
    if (!item) continue;

    const normQuote = normalizeText(quote);
    const isVerified = normQuote.length > 0 && normOriginal.includes(normQuote);

    if (isVerified) {
      const { start, end } = findSpanInOriginal(original, quote);
      const category = VALID_CATEGORIES.has(entry.category) ? entry.category : 'feature';
      confirmed.push({
        id: `c${confirmed.length + 1}`,
        item,
        quote: start >= 0 ? original.slice(start, end) : quote,
        category,
        start,
        end,
      });
    } else {
      demoted++;
      demotedToUnclear.push({
        item,
        quote,
        why: 'Quote could not be verified',
        question: `Can you confirm in writing whether "${item}" is required?`,
        start: -1,
        end: -1,
      });
    }
  }

  const unclear = [];
  for (const entry of rawUnclear) {
    if (!entry || typeof entry !== 'object') continue;
    const item = String(entry.item || '').trim();
    const quote = String(entry.quote || '').trim();
    const normQuote = normalizeText(quote);

    if (!item || !normQuote || !normOriginal.includes(normQuote)) {
      dropped++;
      continue;
    }

    const { start, end } = findSpanInOriginal(original, quote);
    unclear.push({
      id: `u${unclear.length + 1}`,
      item,
      quote: start >= 0 ? original.slice(start, end) : quote,
      why: String(entry.why || 'Requires clarification.').trim(),
      question: String(entry.question || `Could you clarify "${item}"?`).trim(),
      start,
      end,
    });
  }

  for (const d of demotedToUnclear) {
    unclear.push({
      id: `u${unclear.length + 1}`,
      ...d,
    });
  }

  const missing = [];
  for (const entry of rawMissing) {
    if (!entry || typeof entry !== 'object') continue;
    const decision = String(entry.decision || '').trim();
    if (!decision) continue;
    const blocker_rank = clampRank(entry.blocker_rank);
    missing.push({
      id: `m${missing.length + 1}`,
      decision,
      why_it_matters: String(entry.why_it_matters || 'Needed before work can be scoped accurately.').trim(),
      question: String(entry.question || `Can you clarify ${decision.toLowerCase()}?`).trim(),
      blocker_rank,
    });
  }

  // Vague terms: verify positions in original text
  const vague_terms = [];
  const seenSpans = new Set();

  for (const vt of rawVague) {
    if (!vt || typeof vt !== 'object') continue;
    const term = String(vt.term || '').trim();
    if (!term) continue;
    const { start, end } = findWordSpanInOriginal(original, term);
    if (start < 0) continue;
    const spanKey = `${start}:${end}`;
    if (seenSpans.has(spanKey)) continue;
    seenSpans.add(spanKey);

    vague_terms.push({
      term: original.slice(start, end),
      start,
      end,
      explanation: String(vt.explanation || 'Subjective or ambiguous wording.').trim(),
      question: String(vt.question || `What specifically do you mean by "${original.slice(start, end)}"?`).trim(),
    });
  }

  // Supplement with any contract vague terms present in original that weren't already flagged
  for (const ct of contract.VAGUE_TERMS) {
    const { start, end } = findWordSpanInOriginal(original, ct.term);
    if (start >= 0) {
      const spanKey = `${start}:${end}`;
      if (!seenSpans.has(spanKey)) {
        seenSpans.add(spanKey);
        vague_terms.push({
          term: original.slice(start, end),
          start,
          end,
          explanation: ct.explanation,
          question: ct.question,
        });
      }
    }
  }

  vague_terms.sort((a, b) => a.start - b.start);

   // Checklist: built from verified confirmed items only
  const checklist = confirmed.map((c) => c.item);

   // Questions: from the AI's questions, missing decisions and unclear items
  const fromMissing = missing.map((m) => ({
    text: m.question,
    blocker_rank: m.blocker_rank,
  }));
  const fromUnclear = unclear.map((u) => ({
    text: u.question,
    blocker_rank: 3,
  }));
  const questions = [...rawQuestions, ...fromMissing, ...fromUnclear]
    .filter((q) => q && typeof q === 'object' && String(q.text || '').trim())
    .map((q) => {
      const blocker_rank = clampRank(q.blocker_rank);
      return {
        text: String(q.text).trim(),
        blocker_rank,
        tag: deriveQuestionTag(blocker_rank),
      };
    })
        .filter((q, i, arr) => !arr.slice(0, i).some((x) => /deadline/i.test(x.text) && /deadline/i.test(q.text)))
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
      source: 'ai',
      validation: {
        demoted,
        dropped,
      },
    },
  };
}
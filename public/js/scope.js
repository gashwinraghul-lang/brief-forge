function normalizeWords(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'also', 'need', 'want', 'would',
  'like', 'please', 'can', 'you', 'our', 'your', 'will', 'have', 'are', 'was',
  'from', 'into', 'about', 'add', 'include', 'including', 'should', 'could',
  'keep', 'too', 'still', 'just', 'only',
]);

function significantWords(str) {
  return normalizeWords(str).filter((w) => !STOP_WORDS.has(w));
}

function splitClauses(text) {
  return String(text || '')
    .split(/[.!?\n;]+|\b(?:also|plus|and also|in addition)\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
}

/**
 * Compare a later client message against the confirmed scope.
 * Runs 100% in the browser with zero extra API calls.
 */
export function compareScope(laterText, confirmedItems = []) {
  const clauses = splitClauses(laterText);
  const confirmedWordSets = confirmedItems.map((c) => ({
    item: c.item,
    words: new Set(significantWords(`${c.item} ${c.quote}`)),
  }));

  const newItems = [];
  const matchedItems = [];

  for (const clause of clauses) {
    const words = significantWords(clause);
    if (words.length === 0) continue;

    let bestMatch = null;
    let bestRatio = 0;

    for (const c of confirmedWordSets) {
      if (c.words.size === 0) continue;
      let overlap = 0;
      for (const w of words) {
        if (c.words.has(w)) overlap++;
      }
      const ratio = overlap / Math.min(words.length, c.words.size);
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestMatch = c.item;
      }
    }

    if (bestRatio >= 0.45) {
      matchedItems.push({ clause, matchedTo: bestMatch });
    } else {
      newItems.push({
        clause,
        status: 'New, not yet agreed',
      });
    }
  }

  return {
    totalClauses: clauses.length,
    newItems,
    matchedItems,
  };
}

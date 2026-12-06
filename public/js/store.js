const HISTORY_KEY = 'brief_forge_history_v1';
const MAX_HISTORY = 5;

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY) : [];
  } catch {
    return [];
  }
}

function saveHistory(history) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)));
  } catch {
    // Ignore storage quota errors
  }
}

function deriveBriefFromResult(result) {
  const confirmed = result.confirmed || [];
  const missing = result.missing || [];
  const findMissing = (keyword) =>
    missing.find((m) => m.decision.toLowerCase().includes(keyword));

  const findConfirmedByCat = (cat) =>
    confirmed
      .filter((c) => c.category === cat)
      .map((c) => c.item)
      .join('; ');

  const deliverables = findConfirmedByCat('deliverable') || (confirmed.length ? confirmed.map((c) => c.item).join('; ') : 'To be confirmed');
  const features = findConfirmedByCat('feature') || (findMissing('feature') ? 'To be confirmed' : 'To be confirmed');
  const timeline = findConfirmedByCat('date') || (findMissing('deadline') ? 'To be confirmed' : 'To be confirmed');
  const budget = findConfirmedByCat('constraint') || (findMissing('budget') ? 'To be confirmed' : 'To be confirmed');
  const contentOwner = findConfirmedByCat('content') || findConfirmedByCat('responsibility') || 'To be confirmed';
  const audience = findMissing('audience') ? 'To be confirmed' : 'To be confirmed';
  const hosting = findMissing('hosting') ? 'To be confirmed' : 'To be confirmed';
  const signOff = findMissing('sign-off') ? 'To be confirmed' : 'To be confirmed';

  return {
    title: 'Project Brief Draft',
    summary: confirmed.length
      ? `Based on confirmed client details: ${confirmed.map((c) => c.item).join(', ')}.`
      : 'To be confirmed — key project details are still pending client clarification.',
    deliverables,
    features,
    timeline,
    budget,
    contentOwner,
    audience,
    hosting,
    signOff,
    notes: '',
  };
}

const initialState = {
  inputText: '',
  original: '',
  confirmed: [],
  unclear: [],
  missing: [],
  vagueTerms: [],
  checklist: [],
  questions: [],
  brief: {
    title: 'Project Brief Draft',
    summary: 'To be confirmed',
    deliverables: 'To be confirmed',
    features: 'To be confirmed',
    timeline: 'To be confirmed',
    budget: 'To be confirmed',
    contentOwner: 'To be confirmed',
    audience: 'To be confirmed',
    hosting: 'To be confirmed',
    signOff: 'To be confirmed',
    notes: '',
  },
  meta: {
    source: null,
    validation: { demoted: 0, dropped: 0 },
  },
  status: {
    loading: false,
    message: '',
    banner: '',
    rateLimitSeconds: 0,
  },
  highlightedSpan: null, // { start, end, type }
  laterText: '',
  scopeResult: null,
  history: loadHistory(),
};

let state = structuredClone(initialState);
const listeners = new Set();

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) {
    listener(state);
  }
}

export function setState(updater) {
  const patch = typeof updater === 'function' ? updater(state) : updater;
  state = { ...state, ...patch };
  notify();
}

export function setStatus(statusPatch) {
  state = {
    ...state,
    status: { ...state.status, ...statusPatch },
  };
  notify();
}

export function applyAnalysisResult(result, { saveToHistory = true } = {}) {
  const questions = (result.questions || []).map((q, idx) => ({
    id: `q${idx + 1}`,
    text: q.text,
    blocker_rank: q.blocker_rank,
    tag: q.tag,
    selected: q.blocker_rank <= 3,
  }));

  const brief = result.brief || deriveBriefFromResult(result);

  const nextState = {
    ...state,
    original: result.original || '',
    confirmed: result.confirmed || [],
    unclear: result.unclear || [],
    missing: result.missing || [],
    vagueTerms: result.vague_terms || result.vagueTerms || [],
    checklist: result.checklist || [],
    questions,
    brief,
    meta: result.meta || { source: 'ai', validation: { demoted: 0, dropped: 0 } },
    highlightedSpan: null,
    scopeResult: null,
  };

  if (saveToHistory && nextState.original.trim()) {
    const entry = {
      id: `${Date.now()}`,
      createdAt: new Date().toISOString(),
      preview: nextState.original.slice(0, 80).trim(),
      result: {
        original: nextState.original,
        confirmed: nextState.confirmed,
        unclear: nextState.unclear,
        missing: nextState.missing,
        vague_terms: nextState.vagueTerms,
        checklist: nextState.checklist,
        questions: nextState.questions,
        brief: nextState.brief,
        meta: nextState.meta,
      },
    };
    const deduped = state.history.filter((h) => h.result?.original !== nextState.original);
    const updatedHistory = [entry, ...deduped].slice(0, MAX_HISTORY);
    saveHistory(updatedHistory);
    nextState.history = updatedHistory;
  }

  state = nextState;
  notify();
}

export function clearHistory() {
  saveHistory([]);
  state = { ...state, history: [] };
  notify();
}


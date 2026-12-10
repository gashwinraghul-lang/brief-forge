import { getState, setState } from './store.js';

const CATEGORY_FOR = {
  'target audience': 'feature',
  'features': 'feature',
  'content owner': 'responsibility',
  'budget': 'constraint',
  'deadline': 'date',
};

// Which brief editor field each decision fills
const BRIEF_FIELD_FOR = {
  'target audience': 'audience',
  'features': 'features',
  'content owner': 'contentOwner',
  'budget': 'budget',
  'deadline': 'timeline',
};

function setStatus(msg) {
  const el = document.getElementById('clarify-status');
  if (el) el.textContent = msg;
}

function capitalise(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function applyAnswers(answers) {
  const state = getState();
  const resolved = [];
  const stillMissing = [];

  for (const m of state.missing) {
    const hit = answers.find((a) => a.decision.toLowerCase() === m.decision.toLowerCase());
    if (hit) resolved.push({ m, hit });
    else stillMissing.push(m);
  }
  if (resolved.length === 0) return 0;

  const newConfirmed = [
    ...state.confirmed,
    ...resolved.map(({ m, hit }, i) => ({
      id: `c${state.confirmed.length + i + 1}`,
      item: capitalise(m.decision),
      quote: hit.quote,
      category: CATEGORY_FOR[m.decision.toLowerCase()] || 'constraint',
      start: -1,
      end: -1,
    })),
  ];

  // Fill the matching brief editor fields with the client's words
  const newBrief = { ...state.brief };
  for (const { m, hit } of resolved) {
    const field = BRIEF_FIELD_FOR[m.decision.toLowerCase()];
    if (field) newBrief[field] = hit.quote;
  }

  const answeredQuestions = resolved.map(({ m }) => m.question);
  const questions = state.questions.filter((q) => !answeredQuestions.includes(q.text));

  setState({
    confirmed: newConfirmed,
    missing: stillMissing,
    questions,
    brief: newBrief,
    checklist: newConfirmed.map((c) => c.item),
  });
  return resolved.length;
}

export function initClarify() {
  const btn = document.getElementById('clarify-btn');
  const input = document.getElementById('clarify-input');
  if (!btn || !input) return;

  btn.addEventListener('click', async () => {
    const reply = input.value.trim();
    const state = getState();

    if (!state.original) {
      setStatus('Forge a brief first.');
      return;
    }
    if (!reply) {
      setStatus("Paste the client's reply first.");
      return;
    }
    const openDecisions = state.missing.map((m) => m.decision);
    if (openDecisions.length === 0) {
      setStatus('No open decisions left to update.');
      return;
    }

    btn.disabled = true;
    setStatus('Updating brief from the reply...');
    try {
      const res = await fetch('/api/clarify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reply, openDecisions }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(data?.error?.message || 'Could not update the brief.');
        return;
      }

      const count = applyAnswers(data.answers || []);
      setStatus(
        count > 0
          ? `Updated: ${count} item(s) moved to Confirmed from the client's reply.`
          : 'The reply did not clearly answer any open decision.'
      );
    } catch {
      setStatus('Network error. Please try again.');
    } finally {
      btn.disabled = false;
    }
  });
}
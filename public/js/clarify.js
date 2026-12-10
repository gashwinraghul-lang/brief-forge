import { getState, setState, setStatus } from './store.js';

function setClarifyStatus(msg) {
  const el = document.getElementById('clarify-status');
  if (el) el.textContent = msg;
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
      item: m.decision,
      quote: hit.quote,
      category: 'constraint',
      start: -1,
      end: -1,
    })),
  ];

  const resolvedQuestions = resolved.map(({ m }) => m.question);
  const questions = state.questions.filter((q) => !resolvedQuestions.includes(q.text));

  setState({
    confirmed: newConfirmed,
    missing: stillMissing,
    questions,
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
      setClarifyStatus('Forge a brief first.');
      return;
    }
    if (!reply) {
      setClarifyStatus("Paste the client's reply first.");
      return;
    }
    const openDecisions = state.missing.map((m) => m.decision);
    if (openDecisions.length === 0) {
      setClarifyStatus('No open decisions left to update.');
      return;
    }

    setClarifyStatus('Updating brief from the reply...');
    try {
      const res = await fetch('/api/clarify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reply, openDecisions }),
      });
      const data = await res.json();
      if (!res.ok) {
        setClarifyStatus(data?.error?.message || 'Could not update the brief.');
        return;
      }

      const count = applyAnswers(data.answers || []);
      setClarifyStatus(
        count > 0
          ? `Updated: ${count} item(s) confirmed from the client's reply.`
          : 'The reply did not clearly answer any open decision.'
      );
    } catch {
      setClarifyStatus('Network error. Please try again.');
    }
  });
}
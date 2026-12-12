import { compareScope } from './scope.js';
import { getState, setState, setStatus } from './store.js';

export async function checkScope(laterText) {
  const state = getState();
  setStatus({ message: 'Checking the follow-up against the brief...' });

  try {
    const res = await fetch('/api/scopecheck', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        later: laterText,
        confirmed: state.confirmed.map((c) => ({ item: c.item, quote: c.quote })),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'Scope check failed.');

    setState({
      laterText,
      scopeResult: { newItems: data.newItems, matchedItems: data.matchedItems },
    });
    setStatus({ message: 'Scope check complete.' });
  } catch {
    // Fall back to the simple word matching from Round 2
    const result = compareScope(laterText, state.confirmed);
    setState({ laterText, scopeResult: result });
    setStatus({ message: 'AI scope check unavailable, so this used simple word matching.' });
  }
}
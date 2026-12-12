import { getState, setStatus } from './store.js';

const VIEW_PREFIX = '#view=';

export function isViewMode() {
  return window.location.hash.startsWith(VIEW_PREFIX);
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

// Client version: no internal notes, no scope or timeline notes
function buildClientPayload(state) {
  const b = state.brief;
  return {
    title: b.title || 'Project Brief',
    summary: b.summary || '',
    fields: {
      Deliverables: b.deliverables,
      Features: b.features,
      'Target timeline': b.timeline,
      Budget: b.budget,
      'Content owner': b.contentOwner,
      'Target audience': b.audience,
      'Hosting & platform': b.hosting,
      'Sign-off process': b.signOff,
    },
    confirmed: state.confirmed.map((c) => ({ item: c.item, quote: c.quote })),
    open: state.missing.map((m) => m.decision),
    questions: state.questions.map((q) => q.text),
  };
}

export function initShare() {
  const btn = document.getElementById('share-btn');
  if (!btn) return;

  btn.addEventListener('click', async () => {
    const state = getState();
    if (!state.original) {
      setStatus({ message: 'Forge a brief first.' });
      return;
    }
    const encoded = encodeURIComponent(toBase64(JSON.stringify(buildClientPayload(state))));
    const url = `${window.location.origin}${window.location.pathname}${VIEW_PREFIX}${encoded}`;
    try {
      await navigator.clipboard.writeText(url);
      setStatus({ message: 'Share link copied. Anyone with the link can view the client version.' });
    } catch {
      setStatus({ message: `Copy this link: ${url}` });
    }
  });
}

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.textContent = text;
  return n;
}

export function renderClientView() {
  const main = document.querySelector('main');
  if (main) main.style.display = 'none';
  const headerActions = document.querySelector('.header-actions');
  if (headerActions) headerActions.style.display = 'none';

  const container = document.getElementById('client-view');
  if (!container) return;
  container.style.display = 'block';
  container.innerHTML = '';

  let data;
  try {
    const raw = decodeURIComponent(window.location.hash.slice(VIEW_PREFIX.length));
    data = JSON.parse(fromBase64(raw));
  } catch {
    container.appendChild(node('p', 'muted', 'This link is not valid or has been changed.'));
    return;
  }

  container.appendChild(node('h1', '', data.title));
  if (data.summary) container.appendChild(node('p', 'muted', data.summary));

  container.appendChild(node('h2', '', 'Confirmed scope'));
  data.confirmed.forEach((c) => {
    const card = node('div', 'review-card card-confirmed');
    card.appendChild(node('strong', '', c.item));
    card.appendChild(node('p', 'card-why', `"${c.quote}"`));
    container.appendChild(card);
  });

  container.appendChild(node('h2', '', 'Project details'));
  Object.entries(data.fields).forEach(([label, value]) => {
    container.appendChild(node('p', '', `${label}: ${value || 'To be confirmed'}`));
  });

  container.appendChild(node('h2', '', 'Still to be confirmed'));
  if (!data.open.length && !data.questions.length) {
    container.appendChild(node('p', 'muted', 'Nothing open. All decisions are confirmed.'));
  }
  data.open.forEach((d) => container.appendChild(node('p', '', `${d}: To be confirmed`)));
  data.questions.forEach((q, i) => container.appendChild(node('p', '', `${i + 1}. ${q}`)));

  const printBtn = node('button', 'btn btn-secondary', 'Print or save as PDF');
  printBtn.type = 'button';
  printBtn.addEventListener('click', () => window.print());
  container.appendChild(printBtn);

  container.appendChild(node('p', 'muted', 'Read-only client view. Internal notes are not included.'));
}
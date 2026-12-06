import { formatClientSummary } from './clipboard.js';
import { getState, setState } from './store.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Render the original request with:
 * - active quote highlight (from clicking a Confirmed/Unclear card)
 * - Ambiguity Highlighter (vague terms underlined with tooltip explaining why + question)
 */
function renderOriginalText(container, state) {
  container.innerHTML = '';
  const text = state.original;
  if (!text) {
    container.appendChild(el('p', 'muted', 'Paste a project request and click "Forge brief" to see evidence highlights here.'));
    return;
  }

  // Collect non-overlapping annotations
  const markers = [];

  for (const vt of state.vagueTerms || []) {
    if (typeof vt.start === 'number' && vt.start >= 0 && vt.end > vt.start) {
      markers.push({
        start: vt.start,
        end: vt.end,
        kind: 'vague',
        data: vt,
      });
    }
  }

  if (state.highlightedSpan && state.highlightedSpan.start >= 0) {
    markers.push({
      start: state.highlightedSpan.start,
      end: state.highlightedSpan.end,
      kind: `quote-${state.highlightedSpan.type || 'confirmed'}`,
      data: null,
    });
  }

  // Sort by start, prefer active quote highlight if overlapping
  markers.sort((a, b) => a.start - b.start || (a.kind.startsWith('quote') ? -1 : 1));

  // Build flat segments without overlaps (active quote wins on overlap)
  const activeQuote = markers.find((m) => m.kind.startsWith('quote'));
  const filtered = markers.filter((m) => {
    if (m === activeQuote) return true;
    if (!activeQuote) return true;
    return m.end <= activeQuote.start || m.start >= activeQuote.end;
  });

  // Deduplicate remaining overlaps
  const clean = [];
  let cursor = 0;
  for (const m of filtered) {
    if (m.start < cursor) continue;
    clean.push(m);
    cursor = m.end;
  }

  let pos = 0;
  let activeQuoteEl = null;

  for (const m of clean) {
    if (m.start > pos) {
      container.appendChild(document.createTextNode(text.slice(pos, m.start)));
    }

    const slice = text.slice(m.start, m.end);
    if (m.kind.startsWith('quote-')) {
      const mark = el('mark', `quote-highlight ${m.kind}`, slice);
      mark.tabIndex = -1;
      container.appendChild(mark);
      activeQuoteEl = mark;
    } else if (m.kind === 'vague') {
      const span = el('span', 'vague-term', slice);
      span.tabIndex = 0;
      span.setAttribute('role', 'note');
      span.setAttribute(
        'aria-label',
        `Vague term "${slice}": ${m.data.explanation} Suggested question: ${m.data.question}`
      );

      const tooltip = el('span', 'vague-tooltip');
      const whyLine = el('strong', '', `Why "${slice}" is vague: `);
      const whyText = document.createTextNode(m.data.explanation);
      const qLine = el('span', 'vague-tooltip-q', `Ask: ${m.data.question}`);
      tooltip.appendChild(whyLine);
      tooltip.appendChild(whyText);
      tooltip.appendChild(qLine);

      span.appendChild(tooltip);
      container.appendChild(span);
    }

    pos = m.end;
  }

  if (pos < text.length) {
    container.appendChild(document.createTextNode(text.slice(pos)));
  }

  if (activeQuoteEl) {
    activeQuoteEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function renderCompleteness(state) {
  const bar = document.getElementById('completeness-bar');
  const label = document.getElementById('completeness-label');
  const formulaEl = document.getElementById('completeness-formula');
  if (!bar || !label) return;

  const cCount = state.confirmed.length;
  const mCount = state.missing.length;
  const total = cCount + mCount;
  const pct = total === 0 ? 0 : Math.round((cCount / total) * 100);

  bar.style.width = `${pct}%`;
  bar.setAttribute('aria-valuenow', String(pct));
  label.textContent = `${pct}% complete`;
  if (formulaEl) {
    formulaEl.textContent = `${cCount} confirmed / (${cCount} confirmed + ${mCount} missing) = ${pct}%`;
  }
}

function renderReviewColumns(state) {
  const confirmedList = document.getElementById('confirmed-list');
  const unclearList = document.getElementById('unclear-list');
  const missingList = document.getElementById('missing-list');
  const countsEl = {
    confirmed: document.getElementById('confirmed-count'),
    unclear: document.getElementById('unclear-count'),
    missing: document.getElementById('missing-count'),
  };

  if (countsEl.confirmed) countsEl.confirmed.textContent = String(state.confirmed.length);
  if (countsEl.unclear) countsEl.unclear.textContent = String(state.unclear.length);
  if (countsEl.missing) countsEl.missing.textContent = String(state.missing.length);

  // Confirmed
  confirmedList.innerHTML = '';
  if (!state.confirmed.length) {
    confirmedList.appendChild(el('p', 'empty-note', 'No confirmed concrete items found yet.'));
  } else {
    state.confirmed.forEach((item, idx) => {
      const card = el('article', 'review-card card-confirmed');
      const badgeRow = el('div', 'card-meta-row');
      badgeRow.appendChild(el('span', 'badge badge-confirmed', item.category || 'confirmed'));

      if (item.start >= 0) {
        const locateBtn = el('button', 'btn-link locate-btn', 'Locate quote');
        locateBtn.type = 'button';
        locateBtn.addEventListener('click', () => {
          setState({ highlightedSpan: { start: item.start, end: item.end, type: 'confirmed' } });
        });
        badgeRow.appendChild(locateBtn);
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'inline-edit-input';
      input.value = item.item;
      input.setAttribute('aria-label', `Edit confirmed item ${idx + 1}`);
      input.addEventListener('input', (e) => {
        const next = state.confirmed.map((c, i) =>
          i === idx ? { ...c, item: e.target.value } : c
        );
        const nextChecklist = next.map((c) => c.item);
        setState({ confirmed: next, checklist: nextChecklist });
      });

      const quote = el('blockquote', 'evidence-quote', `"${item.quote}"`);
      quote.title = 'Click to highlight this quote in the original request';
      if (item.start >= 0) {
        quote.addEventListener('click', () => {
          setState({ highlightedSpan: { start: item.start, end: item.end, type: 'confirmed' } });
        });
      }

      card.appendChild(badgeRow);
      card.appendChild(input);
      card.appendChild(quote);
      confirmedList.appendChild(card);
    });
  }

  // Unclear
  unclearList.innerHTML = '';
  if (!state.unclear.length) {
    unclearList.appendChild(el('p', 'empty-note', 'No unclear or unverified items flagged.'));
  } else {
    state.unclear.forEach((item, idx) => {
      const card = el('article', 'review-card card-unclear');
      const badgeRow = el('div', 'card-meta-row');
      badgeRow.appendChild(el('span', 'badge badge-unclear', 'Unclear'));

      if (item.start >= 0) {
        const locateBtn = el('button', 'btn-link locate-btn', 'Locate quote');
        locateBtn.type = 'button';
        locateBtn.addEventListener('click', () => {
          setState({ highlightedSpan: { start: item.start, end: item.end, type: 'unclear' } });
        });
        badgeRow.appendChild(locateBtn);
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'inline-edit-input';
      input.value = item.item;
      input.setAttribute('aria-label', `Edit unclear item ${idx + 1}`);
      input.addEventListener('input', (e) => {
        const next = state.unclear.map((u, i) =>
          i === idx ? { ...u, item: e.target.value } : u
        );
        setState({ unclear: next });
      });

      const why = el('p', 'card-why', item.why);
      const quote = el('blockquote', 'evidence-quote', item.quote ? `"${item.quote}"` : '(No matching quote)');
      if (item.start >= 0) {
        quote.addEventListener('click', () => {
          setState({ highlightedSpan: { start: item.start, end: item.end, type: 'unclear' } });
        });
      }

      card.appendChild(badgeRow);
      card.appendChild(input);
      if (item.quote) card.appendChild(quote);
      card.appendChild(why);
      unclearList.appendChild(card);
    });
  }

  // Missing
  missingList.innerHTML = '';
  if (!state.missing.length) {
    missingList.appendChild(el('p', 'empty-note', 'No missing decisions detected.'));
  } else {
    state.missing.forEach((item, idx) => {
      const card = el('article', 'review-card card-missing');
      const badgeRow = el('div', 'card-meta-row');
      badgeRow.appendChild(el('span', 'badge badge-missing', `Rank ${item.blocker_rank} blocker`));

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'inline-edit-input';
      input.value = item.decision;
      input.setAttribute('aria-label', `Edit missing decision ${idx + 1}`);
      input.addEventListener('input', (e) => {
        const next = state.missing.map((m, i) =>
          i === idx ? { ...m, decision: e.target.value } : m
        );
        setState({ missing: next });
      });

      const why = el('p', 'card-why', item.why_it_matters);
      const statusPill = el('span', 'tbc-pill', 'To be confirmed');

      card.appendChild(badgeRow);
      card.appendChild(input);
      card.appendChild(why);
      card.appendChild(statusPill);
      missingList.appendChild(card);
    });
  }
}

function renderBriefEditor(state) {
  const form = document.getElementById('brief-editor-form');
  if (!form) return;

  // Sync values without destroying active input focus
  const fields = [
    'title',
    'summary',
    'deliverables',
    'features',
    'timeline',
    'budget',
    'contentOwner',
    'audience',
    'hosting',
    'signOff',
    'notes',
  ];

  for (const field of fields) {
    const input = form.querySelector(`[data-brief-field="${field}"]`);
    if (input && document.activeElement !== input) {
      input.value = state.brief[field] ?? '';
    }
  }

  const checklistEl = document.getElementById('brief-checklist');
  if (checklistEl && !checklistEl.contains(document.activeElement)) {
    checklistEl.innerHTML = '';
    if (!state.checklist.length) {
      checklistEl.appendChild(
        el('p', 'empty-note', 'No confirmed deliverables yet — checklist only includes Confirmed items.')
      );
    } else {
      state.checklist.forEach((line, idx) => {
        const row = el('div', 'checklist-row');
        const bullet = el('span', 'checklist-box', '☐');
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'inline-edit-input';
        input.value = line;
        input.setAttribute('aria-label', `Deliverable checklist item ${idx + 1}`);
        input.addEventListener('input', (e) => {
          const next = state.checklist.map((item, i) => (i === idx ? e.target.value : item));
          setState({ checklist: next });
        });
        row.appendChild(bullet);
        row.appendChild(input);
        checklistEl.appendChild(row);
      });
    }
  }
}

function renderQuestions(state) {
  const container = document.getElementById('questions-list');
  if (!container || container.contains(document.activeElement)) return;
  container.innerHTML = '';

  if (!state.questions.length) {
    container.appendChild(el('p', 'empty-note', 'No client questions generated yet.'));
    return;
  }

  state.questions.forEach((q, idx) => {
    const row = el('div', 'question-row');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'question-checkbox';
    cb.checked = Boolean(q.selected);
    cb.id = `q-cb-${idx}`;
    cb.setAttribute('aria-label', `Select question ${idx + 1}`);
    cb.addEventListener('change', (e) => {
      const next = state.questions.map((item, i) =>
        i === idx ? { ...item, selected: e.target.checked } : item
      );
      setState({ questions: next });
    });

    const tagClass =
      q.tag === 'Blocks start'
        ? 'tag-start'
        : q.tag === 'Blocks estimate'
          ? 'tag-estimate'
          : 'tag-nice';
    const tag = el('span', `question-tag ${tagClass}`, q.tag);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'inline-edit-input question-input';
    input.value = q.text;
    input.setAttribute('aria-label', `Edit question ${idx + 1}`);
    input.addEventListener('input', (e) => {
      const next = state.questions.map((item, i) =>
        i === idx ? { ...item, text: e.target.value } : item
      );
      setState({ questions: next });
    });

    const controls = el('div', 'question-controls');
    const upBtn = el('button', 'btn-icon', '↑');
    upBtn.type = 'button';
    upBtn.disabled = idx === 0;
    upBtn.setAttribute('aria-label', `Move question ${idx + 1} up`);
    upBtn.addEventListener('click', () => {
      if (idx === 0) return;
      const next = [...state.questions];
      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
      setState({ questions: next });
    });

    const downBtn = el('button', 'btn-icon', '↓');
    downBtn.type = 'button';
    downBtn.disabled = idx === state.questions.length - 1;
    downBtn.setAttribute('aria-label', `Move question ${idx + 1} down`);
    downBtn.addEventListener('click', () => {
      if (idx === state.questions.length - 1) return;
      const next = [...state.questions];
      [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
      setState({ questions: next });
    });

    controls.appendChild(upBtn);
    controls.appendChild(downBtn);

    row.appendChild(cb);
    row.appendChild(tag);
    row.appendChild(input);
    row.appendChild(controls);
    container.appendChild(row);
  });
}

function renderClientReplyPreview(state) {
  const preview = document.getElementById('client-reply-preview');
  if (!preview) return;
  preview.textContent = formatClientSummary(state);
}

function renderScopeResult(state) {
  const box = document.getElementById('scope-results');
  if (!box) return;
  box.innerHTML = '';

  const res = state.scopeResult;
  if (!res) return;

  if (!res.newItems.length && !res.matchedItems.length) {
    box.appendChild(el('p', 'empty-note', 'Paste a follow-up message above to compare against confirmed scope.'));
    return;
  }

  if (res.newItems.length) {
    const heading = el('h4', 'scope-heading-alert', `Flagged Scope Creep (${res.newItems.length})`);
    box.appendChild(heading);
    for (const item of res.newItems) {
      const row = el('div', 'scope-item scope-new');
      row.appendChild(el('span', 'badge badge-missing', 'New, not yet agreed'));
      row.appendChild(el('span', 'scope-clause', item.clause));
      box.appendChild(row);
    }
  } else {
    box.appendChild(el('p', 'scope-ok', 'No new unagreed items detected in this follow-up message.'));
  }

  if (res.matchedItems.length) {
    const heading = el('h4', 'scope-heading-ok', `Already Covered (${res.matchedItems.length})`);
    box.appendChild(heading);
    for (const item of res.matchedItems) {
      const row = el('div', 'scope-item scope-matched');
      row.appendChild(el('span', 'badge badge-confirmed', 'In scope'));
      row.appendChild(el('span', 'scope-clause', `${item.clause} (matches: ${item.matchedTo})`));
      box.appendChild(row);
    }
  }
}

function renderHistory(state, onLoadHistory) {
  const list = document.getElementById('history-list');
  if (!list) return;
  list.innerHTML = '';

  if (!state.history.length) {
    list.appendChild(el('p', 'empty-note', 'No recent briefs saved locally yet.'));
    return;
  }

  for (const entry of state.history) {
    const btn = el('button', 'history-item');
    btn.type = 'button';
    const preview = el('span', 'history-preview', entry.preview + (entry.preview.length >= 80 ? '...' : ''));
    const dateStr = new Date(entry.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const meta = el('span', 'history-meta', `${entry.result?.meta?.source === 'fallback' ? 'Offline' : 'AI'} · ${dateStr}`);
    btn.appendChild(preview);
    btn.appendChild(meta);
    btn.addEventListener('click', () => onLoadHistory(entry));
    list.appendChild(btn);
  }
}

export function renderApp(state, handlers) {
  // Status & banners
  const statusEl = document.getElementById('status-line');
  if (statusEl) {
    if (state.status.rateLimitSeconds > 0) {
      statusEl.textContent = `Too many requests, try again in ${state.status.rateLimitSeconds} seconds.`;
    } else {
      statusEl.textContent = state.status.message || '';
    }
  }

  const bannerEl = document.getElementById('fallback-banner');
  if (bannerEl) {
    if (state.status.banner) {
      bannerEl.textContent = state.status.banner;
      bannerEl.hidden = false;
    } else {
      bannerEl.hidden = true;
    }
  }

  const forgeBtn = document.getElementById('forge-btn');
  if (forgeBtn) {
    forgeBtn.disabled = state.status.loading;
  }

  // Results visibility
  const workspaceEl = document.getElementById('results-workspace');
  const hasResults = Boolean(state.original);
  if (workspaceEl) {
    workspaceEl.hidden = !hasResults;
  }

  if (hasResults) {
    const origBox = document.getElementById('original-display');
    if (origBox) renderOriginalText(origBox, state);

    renderCompleteness(state);

    // Avoid wiping focus inside review lists while user is typing
    const reviewGrid = document.getElementById('review-columns');
    if (reviewGrid && !reviewGrid.contains(document.activeElement)) {
      renderReviewColumns(state);
    }

    renderBriefEditor(state);
    renderQuestions(state);
    renderClientReplyPreview(state);
    renderScopeResult(state);
  }

  renderHistory(state, handlers.onLoadHistory);
}


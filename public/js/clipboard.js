/**
 * Copy text to clipboard with fallback for older/restricted browser contexts.
 */
export async function copyText(text) {
  if (!text) return false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }

  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export function formatChecklistMarkdown(state) {
  if (!state.checklist.length) {
    return '# Deliverables Checklist\n\n_No confirmed deliverables yet — clarify scope with the client first._';
  }
  return [
    '# Deliverables Checklist (Confirmed Only)',
    '',
    ...state.checklist.map((item) => `- [ ] ${item}`),
  ].join('\n');
}

export function formatBriefMarkdown(state) {
  const b = state.brief;
  const lines = [
    `# ${b.title || 'Project Brief Draft'}`,
    '',
    '## Summary',
    b.summary || 'To be confirmed',
    '',
    '## Key Details',
    `- **Deliverables:** ${b.deliverables || 'To be confirmed'}`,
    `- **Features:** ${b.features || 'To be confirmed'}`,
    `- **Target Timeline:** ${b.timeline || 'To be confirmed'}`,
    `- **Budget:** ${b.budget || 'To be confirmed'}`,
    `- **Content Owner:** ${b.contentOwner || 'To be confirmed'}`,
    `- **Target Audience:** ${b.audience || 'To be confirmed'}`,
    `- **Hosting & Platform:** ${b.hosting || 'To be confirmed'}`,
    `- **Sign-off Process:** ${b.signOff || 'To be confirmed'}`,
  ];

  if (b.notes && b.notes.trim()) {
    lines.push('', '## Internal Notes', b.notes.trim());
  }

  lines.push('', '## Confirmed Scope (with Evidence)');
  if (state.confirmed.length) {
    for (const c of state.confirmed) {
      lines.push(`- **${c.item}** — _"${c.quote}"_`);
    }
  } else {
    lines.push('- To be confirmed');
  }

  lines.push('', '## Deliverables Checklist');
  if (state.checklist.length) {
    for (const item of state.checklist) {
      lines.push(`- [ ] ${item}`);
    }
  } else {
    lines.push('- [ ] To be confirmed');
  }

  lines.push('', '## Unclear Points');
  if (state.unclear.length) {
    for (const u of state.unclear) {
      lines.push(`- **${u.item}** (_"${u.quote}"_): ${u.why}`);
    }
  } else {
    lines.push('- None flagged');
  }

  lines.push('', '## Missing Decisions');
  if (state.missing.length) {
    for (const m of state.missing) {
      lines.push(`- **${m.decision}:** To be confirmed (${m.why_it_matters})`);
    }
  } else {
    lines.push('- None');
  }

  lines.push('', '## Prioritised Client Questions');
  if (state.questions.length) {
    state.questions.forEach((q, idx) => {
      lines.push(`${idx + 1}. [${q.tag}] ${q.text}`);
    });
  } else {
    lines.push('1. No open questions.');
  }

  return lines.join('\n');
}

export function formatSelectedQuestions(state) {
  const selected = state.questions.filter((q) => q.selected);
  if (!selected.length) return '';
  return selected.map((q, idx) => `${idx + 1}. [${q.tag}] ${q.text}`).join('\n');
}

export function formatClientSummary(state) {
  const selected = state.questions.filter((q) => q.selected);
  const topQuestions = (selected.length ? selected : state.questions).slice(0, 5);

  const lines = [
    'Hi,',
    '',
    'Thanks for sending over your project request! Here is what we have noted so far:',
  ];

  if (state.confirmed.length) {
    lines.push('');
    for (const c of state.confirmed) {
      lines.push(`- ${c.item}`);
    }
  } else {
    lines.push('', '- Project scope and deliverables are still open to be confirmed.');
  }

  if (topQuestions.length) {
    lines.push(
      '',
      'Before we lock in the estimate and timeline, could you please clarify a few quick points?'
    );
    topQuestions.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q.text}`);
    });
  }

  lines.push('', 'Once we have these details, we can share a firm plan and next steps.');
  return lines.join('\n');
}


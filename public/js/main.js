import { initShare, isViewMode, renderClientView } from './share.js';
import { initClarify } from './clarify.js';
import { analyzeRequest } from './api.js';
import {
  copyText,
  formatBriefMarkdown,
  formatChecklistMarkdown,
  formatClientSummary,
  formatSelectedQuestions,
} from './clipboard.js';
import { analyzeFallback, loadContract } from './fallback.js';
import { renderApp } from './render.js';
import { initScene } from './scene.js';
import { compareScope } from './scope.js';
import {
  applyAnalysisResult,
  clearHistory,
  getState,
  setState,
  setStatus,
  subscribe,
} from './store.js';

const MAX_CHARS = 4000;
let rateLimitTimer = null;

function startRateLimitCountdown(seconds) {
  if (rateLimitTimer) clearInterval(rateLimitTimer);
  let remaining = Math.max(1, seconds);
  setStatus({ loading: false, rateLimitSeconds: remaining, message: '' });

  rateLimitTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(rateLimitTimer);
      rateLimitTimer = null;
      setStatus({ rateLimitSeconds: 0, message: 'Ready to forge again.' });
    } else {
      setStatus({ rateLimitSeconds: remaining });
    }
  }, 1000);
}

function triggerHammerAnimation(btn) {
  if (!btn) return;
  btn.classList.remove('is-forging');
  void btn.offsetWidth; // restart CSS animation
  btn.classList.add('is-forging');
}

function triggerReviewReveal() {
  const cols = document.getElementById('review-columns');
  if (!cols) return;
  cols.classList.remove('reveal-columns');
  void cols.offsetWidth;
  cols.classList.add('reveal-columns');
}

async function handleForge() {
  const inputEl = document.getElementById('request-input');
  const forgeBtn = document.getElementById('forge-btn');
  const text = (inputEl?.value || '').trim();

  if (!text) {
    setStatus({ message: 'Please paste a project request first.', banner: '' });
    inputEl?.focus();
    return;
  }

  if (text.length > MAX_CHARS) {
    setStatus({ message: `Request exceeds ${MAX_CHARS} characters.`, banner: '' });
    return;
  }

  if (rateLimitTimer) {
    clearInterval(rateLimitTimer);
    rateLimitTimer = null;
  }

  triggerHammerAnimation(forgeBtn);
  setStatus({
    loading: true,
    message: 'Forging...',
    banner: '',
    rateLimitSeconds: 0,
  });

  try {
    const result = await analyzeRequest(text);
    applyAnalysisResult(result);
    setStatus({
      loading: false,
      message: `Brief forged via AI (${result.confirmed.length} confirmed, ${result.unclear.length} unclear, ${result.missing.length} missing).`,
      banner: '',
    });
    triggerReviewReveal();
  } catch (err) {
    if (err?.code === 'RATE_LIMITED') {
      startRateLimitCountdown(err.retryAfter || 30);
      return;
    }

    // Any other error or timeout -> offline rule-based fallback
    const fallbackResult = await analyzeFallback(text);
    applyAnalysisResult(fallbackResult);
    setStatus({
      loading: false,
      message: `Offline draft ready (${fallbackResult.confirmed.length} confirmed, ${fallbackResult.unclear.length} unclear, ${fallbackResult.missing.length} missing).`,
      banner: 'Offline draft: AI analysis was unavailable, so this uses simple rules.',
    });
    triggerReviewReveal();
  }
}

function updateCharCounter(len) {
  const counter = document.getElementById('char-counter');
  if (!counter) return;
  counter.textContent = `${len} / ${MAX_CHARS}`;
  counter.classList.toggle('over-limit', len > MAX_CHARS);
}

async function flashCopied(btn, originalLabel) {
  if (!btn) return;
  btn.textContent = 'Copied!';
  setTimeout(() => {
    btn.textContent = originalLabel;
  }, 1600);
}

function init() {
    if (isViewMode()) {
    renderClientView();
    return;
  }
  loadContract();
  initClarify();
  initShare();
  initScene(document.getElementById('bg-canvas'));

  const handlers = {
    onLoadHistory: (entry) => {
      const inputEl = document.getElementById('request-input');
      if (inputEl) {
        inputEl.value = entry.result.original;
        updateCharCounter(entry.result.original.length);
      }
      applyAnalysisResult(entry.result, { saveToHistory: false });
      setStatus({
        loading: false,
        message: 'Loaded from recent local briefs.',
        banner:
          entry.result?.meta?.source === 'fallback'
            ? 'Offline draft: AI analysis was unavailable, so this uses simple rules.'
            : '',
      });
      triggerReviewReveal();
    },
  };

  subscribe((state) => renderApp(state, handlers));
  renderApp(getState(), handlers);

  const inputEl = document.getElementById('request-input');
  inputEl?.addEventListener('input', (e) => {
    updateCharCounter(e.target.value.length);
  });

  document.getElementById('forge-btn')?.addEventListener('click', handleForge);

  document.getElementById('example-vague-btn')?.addEventListener('click', () => {
    const sample = 'We need a website for our startup, ASAP.';
    if (inputEl) {
      inputEl.value = sample;
      updateCharCounter(sample.length);
      inputEl.focus();
    }
  });

  document.getElementById('example-half-btn')?.addEventListener('click', () => {
    const sample =
      'Hi! We need a 5-page marketing website on Webflow for our B2B accounting software by June 15. Budget is $4,500. We want it modern and clean with a contact form and blog, and our team will provide the copy.';
    if (inputEl) {
      inputEl.value = sample;
      updateCharCounter(sample.length);
      inputEl.focus();
    }
  });

  // Brief editor two-way binding
  const briefForm = document.getElementById('brief-editor-form');
  briefForm?.addEventListener('input', (e) => {
    const field = e.target?.dataset?.briefField;
    if (!field) return;
    const current = getState().brief;
    setState({ brief: { ...current, [field]: e.target.value } });
  });

  // Copy buttons
  const bindCopy = (id, getText) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const label = btn.textContent;
    btn.addEventListener('click', async () => {
      const text = getText(getState());
      if (!text) {
        setStatus({ message: 'Nothing selected to copy.' });
        return;
      }
      const ok = await copyText(text);
      if (ok) {
        flashCopied(btn, label);
        setStatus({ message: `${label} copied to clipboard.` });
      } else {
        setStatus({ message: 'Clipboard copy failed. Please copy manually.' });
      }
    });
  };

  bindCopy('copy-brief-btn', formatBriefMarkdown);
  bindCopy('copy-full-brief-btn', formatBriefMarkdown);
  bindCopy('copy-checklist-btn', formatChecklistMarkdown);
  bindCopy('copy-selected-questions-btn', formatSelectedQuestions);
  bindCopy('copy-client-summary-btn', formatClientSummary);
  bindCopy('copy-reply-preview-btn', formatClientSummary);

  // Scope creep comparison
  document.getElementById('compare-scope-btn')?.addEventListener('click', () => {
    const laterEl = document.getElementById('scope-later-input');
    const laterText = (laterEl?.value || '').trim();
    if (!laterText) {
      setStatus({ message: 'Paste a follow-up client message to check for scope creep.' });
      return;
    }
    const result = compareScope(laterText, getState().confirmed);
    setState({ laterText, scopeResult: result });
  });

  // Clear history
  document.getElementById('clear-history-btn')?.addEventListener('click', () => {
    clearHistory();
    setStatus({ message: 'Recent local briefs cleared.' });
  });
}

document.addEventListener('DOMContentLoaded', init);


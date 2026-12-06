import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeFallback } from '../public/js/fallback.js';
import { compareScope } from '../public/js/scope.js';
import {
  formatBriefMarkdown,
  formatChecklistMarkdown,
  formatClientSummary,
} from '../public/js/clipboard.js';

// Provide local shared/contract.json via mocked fetch for Node test context
const contractJson = readFileSync(new URL('../shared/contract.json', import.meta.url), 'utf8');
globalThis.fetch = async (url) => {
  if (String(url) === '/shared/contract.json') {
    return new Response(contractJson, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  throw new Error(`Unexpected fetch: ${url}`);
};

async function runTests() {
  // 1. Vague startup request
  {
    const text = 'We need a website for our startup, ASAP.';
    const res = await analyzeFallback(text);
    assert.equal(res.meta.source, 'fallback');
    assert.ok(res.vague_terms.some((v) => v.term.toLowerCase() === 'asap'), 'ASAP flagged as vague');
    const missingNames = res.missing.map((m) => m.decision.toLowerCase());
    assert.ok(missingNames.some((d) => d.includes('page count')));
    assert.ok(missingNames.some((d) => d.includes('deadline')));
    assert.ok(missingNames.some((d) => d.includes('content')));
    assert.ok(missingNames.some((d) => d.includes('audience')));
    assert.ok(res.questions.length > 0);
    for (let i = 1; i < res.questions.length; i++) {
      assert.ok(res.questions[i].blocker_rank >= res.questions[i - 1].blocker_rank);
    }
  }

  // 2. "Build a modern website quickly."
  {
    const text = 'Build a modern website quickly.';
    const res = await analyzeFallback(text);
    const terms = res.vague_terms.map((v) => v.term.toLowerCase());
    assert.ok(terms.includes('modern'));
    assert.ok(terms.includes('quickly'));
    assert.ok(res.missing.length >= 5);
    assert.ok(res.checklist.length <= 1);
  }

  // 3. Complete request -> high completeness score
  {
    const text =
      'We need a 6-page marketing website on Webflow for our B2B SaaS customers. ' +
      'Target launch is October 15 and our budget is $8,000. ' +
      'Our team will write all copy and provide photos. ' +
      'We need a contact form and blog, our founder will sign off, and we have Figma brand guidelines.';
    const res = await analyzeFallback(text);
    const score = res.confirmed.length / (res.confirmed.length + res.missing.length);
    assert.ok(score >= 0.75, `Expected high completeness score, got ${score}`);
  }

  // 4. Scope creep comparison
  {
    const confirmed = [
      { item: '5-page marketing website on Webflow', quote: '5-page marketing website on Webflow' },
      { item: 'Contact form and blog', quote: 'contact form and blog' },
    ];
    const later = 'Also can we add a member login portal and Stripe subscriptions? Keep the blog too.';
    const cmp = compareScope(later, confirmed);
    assert.ok(cmp.newItems.some((n) => n.status === 'New, not yet agreed' && /member login/i.test(n.clause)));
    assert.ok(cmp.matchedItems.some((m) => /blog/i.test(m.clause)));
  }

  // 5. Clipboard formatters never include internal notes in client summary
  {
    const fakeState = {
      confirmed: [{ item: '5-page website', quote: '5-page website' }],
      unclear: [],
      missing: [{ decision: 'Budget', why_it_matters: 'Scope', blocker_rank: 1 }],
      checklist: ['5-page website'],
      questions: [{ text: 'What is your budget?', blocker_rank: 1, tag: 'Blocks start', selected: true }],
      brief: {
        title: 'Acme Brief',
        summary: '5-page website',
        deliverables: '5-page website',
        features: 'To be confirmed',
        timeline: 'To be confirmed',
        budget: 'To be confirmed',
        contentOwner: 'To be confirmed',
        audience: 'To be confirmed',
        hosting: 'To be confirmed',
        signOff: 'To be confirmed',
        notes: 'SECRET_INTERNAL_NOTE',
      },
    };
    const clientSummary = formatClientSummary(fakeState);
    assert.ok(!clientSummary.includes('SECRET_INTERNAL_NOTE'));
    assert.ok(clientSummary.includes('What is your budget?'));

    const fullMd = formatBriefMarkdown(fakeState);
    assert.ok(fullMd.includes('SECRET_INTERNAL_NOTE'));
    assert.ok(fullMd.includes('- [ ] 5-page website'));

    const checklistMd = formatChecklistMarkdown(fakeState);
    assert.ok(checklistMd.includes('- [ ] 5-page website'));
  }

  console.log('All frontend logic tests passed!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});


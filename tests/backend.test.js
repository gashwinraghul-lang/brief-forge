import assert from 'node:assert/strict';
import http from 'node:http';
import analyzeHandler from '../api/analyze.js';
import { resetRateLimit } from '../api/_lib/rateLimit.js';
import { validateAnalysis } from '../api/_lib/validate.js';

function startTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => analyzeHandler(req, res));
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function runTests() {
  const { server, url } = await startTestServer();
  const originalKey = process.env.GROQ_API_KEY;

  try {
    // 1. Non-POST -> 405
    {
      const res = await fetch(url, { method: 'GET' });
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const body = await res.json();
      assert.equal(body.error.code, 'METHOD_NOT_ALLOWED');
    }

    // 2. Empty text -> 400
    {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: '   ' }),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.error.code, 'INVALID_INPUT');
    }

    // 3. Text over 4000 chars -> 413
    {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'a'.repeat(4001) }),
      });
      assert.equal(res.status, 413);
      const body = await res.json();
      assert.equal(body.error.code, 'TOO_LONG');
    }

    // 4. Missing GROQ_API_KEY -> 503, no stack trace
    {
      resetRateLimit();
      delete process.env.GROQ_API_KEY;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
        body: JSON.stringify({ text: 'We need a website for our startup, ASAP.' }),
      });
      assert.equal(res.status, 503);
      const text = await res.text();
      assert.ok(!text.includes('at '), 'Should not expose stack trace');
      const body = JSON.parse(text);
      assert.equal(body.error.code, 'AI_NOT_CONFIGURED');
    }

    // 5. 11 requests in one minute from one IP -> 429 on 11th with Retry-After
    {
      resetRateLimit();
      delete process.env.GROQ_API_KEY;
      for (let i = 0; i < 10; i++) {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
          body: JSON.stringify({ text: 'Valid request text' }),
        });
        assert.equal(r.status, 503);
      }
      const r11 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ text: 'Valid request text' }),
      });
      assert.equal(r11.status, 429);
      assert.ok(Number(r11.headers.get('retry-after')) >= 1);
      const body11 = await r11.json();
      assert.equal(body11.error.code, 'RATE_LIMITED');
    }

    // 6. Groq returns 429 -> 429 RATE_LIMITED with Retry-After
    {
      resetRateLimit();
      process.env.GROQ_API_KEY = 'gsk_test_429';
      const origFetch = globalThis.fetch;
      globalThis.fetch = async (targetUrl, opts) => {
        if (String(targetUrl).includes('api.groq.com/openai/v1/chat/completions')) {
          return new Response(
            JSON.stringify({ error: { message: 'Rate limit reached' } }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(targetUrl, opts);
      };

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.2' },
          body: JSON.stringify({ text: 'Build a landing page.' }),
        });
        assert.equal(res.status, 429);
        assert.equal(res.headers.get('retry-after'), '30');
        const body = await res.json();
        assert.equal(body.error.code, 'RATE_LIMITED');
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    // 7. Groq returns 500 -> 502 AI_UPSTREAM, and the key never appears in the response
    {
      resetRateLimit();
      process.env.GROQ_API_KEY = 'gsk_secret_key_never_leak_999';
      const origFetch = globalThis.fetch;
      globalThis.fetch = async (targetUrl, opts) => {
        if (String(targetUrl).includes('api.groq.com/openai/v1/chat/completions')) {
          return new Response(
            JSON.stringify({ error: { message: 'Upstream failure with gsk_secret_key_never_leak_999' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(targetUrl, opts);
      };

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.3' },
          body: JSON.stringify({ text: 'Build a landing page.' }),
        });
        assert.equal(res.status, 502);
        const text = await res.text();
        assert.ok(!text.includes('gsk_secret_key_never_leak_999'), 'Key must never appear in response');
        const body = JSON.parse(text);
        assert.equal(body.error.code, 'AI_UPSTREAM');
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    // 8. Groq returns invalid JSON twice -> 502 AI_BAD_RESPONSE
    {
      resetRateLimit();
      process.env.GROQ_API_KEY = 'gsk_test_bad_json';
      const origFetch = globalThis.fetch;
      let calls = 0;
      globalThis.fetch = async (targetUrl, opts) => {
        if (String(targetUrl).includes('api.groq.com/openai/v1/chat/completions')) {
          calls++;
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '{not valid json' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(targetUrl, opts);
      };

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.4' },
          body: JSON.stringify({ text: 'Build a landing page.' }),
        });
        assert.equal(calls, 2, 'Should retry once on invalid JSON');
        assert.equal(res.status, 502);
        const body = await res.json();
        assert.equal(body.error.code, 'AI_BAD_RESPONSE');
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    // 9. Groq returns JSON with missing keys -> defaults applied, no crash
    {
      resetRateLimit();
      process.env.GROQ_API_KEY = 'gsk_test_partial';
      const origFetch = globalThis.fetch;
      globalThis.fetch = async (targetUrl, opts) => {
        if (String(targetUrl).includes('api.groq.com/openai/v1/chat/completions')) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      confirmed: [
                        { item: 'Startup website', quote: 'website for our startup', category: 'deliverable' },
                      ],
                      // unclear, missing, vague_terms, checklist, questions, original omitted
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(targetUrl, opts);
      };

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.5' },
          body: JSON.stringify({ text: 'We need a website for our startup, ASAP.' }),
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.meta.source, 'ai');
        assert.equal(body.confirmed.length, 1);
        assert.deepEqual(body.unclear, []);
        assert.deepEqual(body.missing, []);
        assert.deepEqual(body.checklist, []);
        assert.deepEqual(body.questions, []);
        assert.ok(body.vague_terms.some((v) => v.term === 'ASAP'));
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    // 10. Validation: fabricated quote demoted/dropped, checklist filtered, questions sorted
    {
      const input = 'We need a website for our startup, ASAP.';
      const raw = {
        confirmed: [
          { item: 'Startup website', quote: 'website for our startup', category: 'deliverable' },
          { item: '5 pages included', quote: 'five pages with CMS', category: 'feature' },
        ],
        unclear: [
          { item: 'Urgent timeline', quote: 'ASAP', why: 'Not a date', question: 'What date?' },
          { item: 'Hallucinated unclear', quote: 'never existed in text', why: 'Fake', question: 'Fake?' },
        ],
        missing: [
          { decision: 'Design references', why_it_matters: 'Visual alignment', question: 'Any refs?', blocker_rank: 5 },
          { decision: 'Budget', why_it_matters: 'Scope', question: 'What budget?', blocker_rank: 1 },
        ],
        vague_terms: [
          { term: 'ASAP', explanation: 'No concrete date', question: 'Exact launch date?' },
        ],
        checklist: ['Startup website', '5 pages included'],
        questions: [
          { text: 'Any design refs?', blocker_rank: 5 },
          { text: 'What is the budget?', blocker_rank: 1 },
          { text: 'Who is the audience?', blocker_rank: 3 },
        ],
      };

      const validated = validateAnalysis(raw, input);
      assert.equal(validated.meta.validation.demoted, 1);
      assert.equal(validated.meta.validation.dropped, 1);
      assert.equal(validated.confirmed.length, 1);
      assert.equal(validated.confirmed[0].id, 'c1');
      assert.ok(validated.confirmed[0].start >= 0);
      assert.equal(validated.unclear.length, 2);
      assert.equal(validated.unclear[1].why, 'Quote could not be verified');
      assert.deepEqual(validated.checklist, ['Startup website']);
      assert.equal(validated.questions[0].tag, 'Blocks start');
      assert.equal(validated.questions[1].tag, 'Blocks estimate');
      assert.equal(validated.questions[2].tag, 'Nice to know');
    }

    console.log('All backend tests passed!');
  } finally {
    if (originalKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalKey;
    server.close();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

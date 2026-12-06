# Brief Forge

Turn vague client project requests (emails, Slack messages, chat threads) into structured, editable project briefs—with **quote-verified** Confirmed items, flagged Unclear/vague wording, Missing decisions marked `To be confirmed`, and prioritised client questions.

> **Core promise:** Every Confirmed and Unclear item quotes the exact phrase from the original request. Assumptions are never presented as facts.

---

## Features

- **Evidence & Scope Review**: Side-by-side Original Request with **Confirmed**, **Unclear**, and **Missing** columns. Clicking any item scrolls to and highlights its exact quote.
- **Ambiguity Highlighter**: Vague words (`modern`, `simple`, `ASAP`, `quickly`, etc.) are underlined inline with hover/focus explanations and clarifying questions.
- **Completeness Score**: Transparent percentage bar (`confirmed / (confirmed + missing)`) with formula tooltip.
- **Editable Brief & Checklist**: Every field is editable inline, unresolved fields default to `To be confirmed`, and the Deliverables Checklist is built **only** from Confirmed items.
- **Blocker Ladder & Client Reply Preview**: Questions ranked by blocking impact (`Blocks start`, `Blocks estimate`, `Nice to know`) with checkboxes, up/down reordering, inline editing, and a ready-to-send client reply preview.
- **Scope Creep Alert**: Paste a later follow-up message to flag new unagreed requests (`New, not yet agreed`) locally with zero extra API calls.
- **Offline-first Fallback**: If the AI endpoint is unavailable, times out, or returns an error, a rule-based analyzer runs in the browser using `shared/contract.json`.
- **Local History**: Last 5 briefs saved in `localStorage` (never sent to the server), with a `Clear history` button.

---

## Project Structure

```text
brief-forge/
├── api/
│   ├── analyze.js            # POST /api/analyze: input checks, rate limit, AI call, validation
│   └── _lib/
│       ├── llm.js            # callLLM(): REST call to Groq with JSON mode & 12s timeout
│       ├── validate.js       # quote verification, checklist filtering, sorting, positions
│       ├── rateLimit.js      # in-memory per-IP limiter (10 req/min)
│       └── contract.js       # imports shared/contract.json
├── public/
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── main.js           # wires UI events and analyze flow
│       ├── api.js            # ONLY module calling /api/analyze (15s timeout)
│       ├── fallback.js       # browser rule-based analyzer
│       ├── render.js         # renders UI from store
│       ├── store.js          # single shared state object
│       ├── scope.js          # Scope Creep comparison (browser only)
│       ├── scene.js          # Three.js r128 background
│       └── clipboard.js      # copy & Markdown/client summary formatters
├── shared/
│   └── contract.json         # MAX_INPUT_CHARS, RATE_LIMIT, VAGUE_TERMS, DECISIONS
├── tests/
│   ├── backend.test.js
│   └── frontend.test.js
├── server.js                 # local Node dev server
├── vercel.json               # 15s maxDuration & static/API routing
├── .env.example
└── package.json
```

---

## Setup & Running Locally

1. **Copy environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   Create a Groq API key at [https://console.groq.com](https://console.groq.com) (**API Keys → Create API key**), then edit `.env.local`:
   ```env
   GROQ_API_KEY=your_groq_key_here
   GROQ_MODEL=openai/gpt-oss-20b
   ```
   *(Never commit `.env` or `.env.local`.)*

2. **Run locally:**
   - With Vercel CLI: `vercel dev`
   - Or with Node.js (v18+): `npm run dev` (opens on `http://localhost:3000`)

3. **Run tests:**
   ```bash
   node tests/backend.test.js
   node tests/frontend.test.js
   ```

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `GROQ_API_KEY` | Yes (for AI mode) | — | Groq API key (server-side only; never sent to browser) |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Groq model ID |

> **Groq Free Tier Notice:** When `GROQ_API_KEY` is configured, submitted project request text is sent to the Groq API (`https://api.groq.com/openai/v1/chat/completions`) from the serverless backend. Groq free-tier limits are per model and per account, and can change—check the Groq console for current values.

---

## API Contract

- **Endpoint:** `POST /api/analyze`
- **Request:** `{ "text": string }` (1–4000 characters)
- **Headers:** `Cache-Control: no-store` on all responses.
- **Success (`200`):** Returns `{ original, confirmed, unclear, missing, vague_terms, checklist, questions, meta }`.
- **Errors (`{ "error": { "code", "message" } }`):**
  - `400 INVALID_INPUT` — missing, non-string, or empty `text`
  - `405 METHOD_NOT_ALLOWED` — non-POST request
  - `413 TOO_LONG` — `text` over 4000 characters
  - `429 RATE_LIMITED` — >10 requests/minute per IP (includes `Retry-After` header)
  - `502 AI_UPSTREAM` / `AI_BAD_RESPONSE` — upstream Groq error or invalid JSON/shape after 1 retry
  - `503 AI_NOT_CONFIGURED` — `GROQ_API_KEY` missing on server
  - `504 AI_TIMEOUT` — Groq did not respond within 12 seconds
  - `500 INTERNAL` — unexpected error (no stack traces exposed)

---

## How Validation & Fallback Work

- **Validation (`api/_lib/validate.js`):** Normalises whitespace, casing, and curly quotes. Every `confirmed` item whose `quote` is not a substring of the normalised input is **demoted** to `unclear` (`why: "Quote could not be verified"`). Every `unclear` item without a real quote is **dropped**. Counts are reported in `meta.validation`. The `checklist` is filtered to only Confirmed items, and `questions` are sorted by `blocker_rank` ascending.
- **Fallback (`public/js/fallback.js`):** When `/api/analyze` fails or times out (except `429` rate limit, which shows a countdown), the browser runs a rule-based analyzer using `shared/contract.json` and displays: *"Offline draft: AI analysis was unavailable, so this uses simple rules."*

---

## Demo Script (3 Examples)

1. **Vague Request:**
   > `We need a website for our startup, ASAP.`
   - Flags `ASAP` as vague; marks page count, deadline, content owner, budget, and target audience as Missing; ranks blocking questions.

2. **Half-Complete Request:**
   > `Hi! We need a 5-page marketing website on Webflow for our B2B accounting software by June 15. Budget is $4,500. We want it modern and clean with a contact form and blog, and our team will provide the copy.`
   - Confirms Webflow, 5 pages, June 15, $4,500, contact form, blog, and content ownership; flags `modern` and `clean` as vague; identifies missing sign-off and design references.

3. **Later Change (Scope Creep Alert):**
   > `Also can we add a member login portal, Stripe subscriptions, and a blog?`
   - Paste into **Scope Creep Alert** after forging Example 2: `blog` is recognized as in-scope, while `member login portal` and `Stripe subscriptions` are flagged as **New, not yet agreed**.


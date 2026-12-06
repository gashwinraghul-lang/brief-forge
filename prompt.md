PROJECT: Brief Forge

Build a full-stack website where a user pastes a vague project request (chat or email) and receives an editable draft brief. The brief separates Confirmed, Unclear and Missing details, quotes the original wording, and never presents assumptions as facts. The only input is pasted text. No integrations (no email, Slack, Google Docs, payments, login or contracts).

=====================================================
1. CORE REQUIREMENTS (all must be met)
=====================================================
- Accept one pasted project request as the input, and show its original wording alongside the review.
- Extract explicit deliverables, features, constraints, dates and responsibilities when they are stated.
- Label each point as Confirmed, Unclear or Missing.
- For Confirmed and Unclear items, show the exact phrase from the request that supports it.
- Flag vague terms (modern, simple, quick, ASAP, clean, user-friendly, soon, etc.) and explain why each is vague.
- Identify important decisions the request does not settle (page count, deadline, content owner, target audience, budget, features, sign-off, hosting, design references).
- Generate an editable brief and a deliverables checklist built ONLY from Confirmed items.
- Mark every unresolved field as "To be confirmed".
- Suggest a short, prioritised list of client questions (most blocking first) that the user can copy and send.
- The user must be able to edit everything and copy the result.

=====================================================
2. STACK
=====================================================
- Frontend: plain HTML, CSS and vanilla JavaScript (ES modules). No framework.
- Backend: one Node.js serverless function, /api/analyze.js, deployed on Vercel.
- AI: Google Gemini API, called over REST from the backend with a JSON response schema.
  - Model from env var GEMINI_MODEL, default "gemini-2.5-flash".
  - Key from env var GEMINI_API_KEY. The key must never reach the browser.
- Hosting: Vercel, serving static files and the API from one project (no CORS issues).
- Version control: GitHub. Commit .env.example, never .env or .env.local.

=====================================================
3. PROJECT STRUCTURE
=====================================================
brief-forge/
├── api/
│   ├── analyze.js            // POST endpoint: input checks, rate limit, AI call, validation
│   └── _lib/
│       ├── gemini.js         // callGemini(): REST call to Gemini with schema and timeout
│       ├── validate.js       // quote verification, checklist filtering, sorting, positions
│       ├── rateLimit.js      // in-memory per-IP limiter
│       └── contract.js       // imports shared/contract.json
├── public/
│   ├── index.html
│   ├── css/styles.css
│   ├── js/
│   │   ├── main.js           // wires UI events and the analyse flow
│   │   ├── api.js            // the ONLY module that calls /api/analyze
│   │   ├── fallback.js       // rule-based analyser that runs in the browser
│   │   ├── render.js         // draws review, brief editor, questions
│   │   ├── store.js          // single state object shared by all screens
│   │   ├── scope.js          // Scope Creep comparison (browser only)
│   │   ├── scene.js          // Three.js animated background
│   │   └── clipboard.js      // copy helpers
├── shared/
│   └── contract.json         // limits, vague-word list, decision list (used by front AND back)
├── .env.example
├── .gitignore                // .env, .env.local, node_modules
├── vercel.json
├── package.json
└── README.md

shared/contract.json holds MAX_INPUT_CHARS (4000), RATE_LIMIT (10 per minute per IP), the vague-word list and the decision list. Both api/_lib/contract.js and public/js/fallback.js import it, so front and back never drift apart.

=====================================================
4. CONFIGURATION
=====================================================
.env.example:
  GEMINI_API_KEY=your_key_here
  GEMINI_MODEL=gemini-2.5-flash

Local development: copy .env.example to .env.local, add the real key, run `vercel dev`. The site and /api/analyze run together on one port.

Production: the key is added in Vercel under Settings → Environment Variables (GEMINI_API_KEY and GEMINI_MODEL), then redeploy. .env.local is not used in production.

vercel.json: set the function timeout to 15 seconds. Route /api/* to the function and serve everything else from public/.

=====================================================
5. API CONTRACT (frontend and backend agree on this exactly)
=====================================================
Endpoint: POST /api/analyze
Request (application/json): { "text": string }

Success, HTTP 200:
{
  "original": string,
  "confirmed": [{ "id": "c1", "item": string, "quote": string,
                  "category": "deliverable" | "feature" | "content" | "date" | "constraint" | "responsibility",
                  "start": number, "end": number }],
  "unclear":   [{ "id": "u1", "item": string, "quote": string, "why": string, "question": string,
                  "start": number, "end": number }],
  "missing":   [{ "id": "m1", "decision": string, "why_it_matters": string, "question": string,
                  "blocker_rank": 1 | 2 | 3 | 4 | 5 }],
  "vague_terms": [{ "term": string, "start": number, "end": number, "explanation": string, "question": string }],
  "checklist": [string],
  "questions": [{ "text": string, "blocker_rank": 1 | 2 | 3 | 4 | 5,
                  "tag": "Blocks start" | "Blocks estimate" | "Nice to know" }],
  "meta": { "source": "ai" | "fallback", "validation": { "demoted": number, "dropped": number } }
}

Errors, always JSON: { "error": { "code": string, "message": string } }
- 400 INVALID_INPUT: text missing, not a string, or empty after trimming.
- 405 METHOD_NOT_ALLOWED: anything other than POST.
- 413 TOO_LONG: text over 4000 characters.
- 429 RATE_LIMITED: too many requests. Include a Retry-After header in seconds.
- 502 AI_BAD_RESPONSE: Gemini returned unusable output after one retry.
- 502 AI_UPSTREAM: Gemini returned an error status other than 429.
- 503 AI_NOT_CONFIGURED: GEMINI_API_KEY is missing on the server.
- 504 AI_TIMEOUT: Gemini did not answer within 12 seconds.
- 500 INTERNAL: anything else. Never expose stack traces.

All responses set Cache-Control: no-store.

=====================================================
6. BACKEND (api/analyze.js and api/_lib/gemini.js)
=====================================================
analyze.js, in order:
1. Reject non-POST with 405.
2. Parse the JSON body. Reject with 400 if text is missing, not a string, or empty after trimming.
3. Reject with 413 if text.length > 4000.
4. Rate-limit by client IP (first address in x-forwarded-for). 10 requests per minute. Return 429 with Retry-After when exceeded.
5. Call callGemini(). Map its errors to the codes above.
6. Run validate.js on the result. Set meta.source = "ai".
7. Return 200.
8. Never store or log the submitted text. Log only the status code and duration.

gemini.js, callGemini(text):
- Read GEMINI_API_KEY and GEMINI_MODEL from process.env. If the key is missing, throw an error that maps to 503.
- Call POST https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent
- Send the key in the header "x-goog-api-key". Never put it in the URL.
- Body:
  - systemInstruction: "Extract only what the text states. Do not infer, guess or add requirements. For every confirmed and unclear item, copy the exact phrase from the text as the quote. If something is not stated, put it in missing, never in confirmed. Output only JSON matching the schema."
  - contents: the user's text, wrapped as the request to analyse
  - generationConfig: responseMimeType "application/json", and responseSchema matching the API contract
- Abort after 12 seconds with AbortController. On abort, throw an error that maps to 504.
- HTTP 429 from Gemini maps to 429 for the client (RATE_LIMITED, with Retry-After 30). Other non-OK statuses map to 502 AI_UPSTREAM.
- Read the text at candidates[0].content.parts[0].text. If it is empty, throw EMPTY_RESPONSE.
- JSON.parse it. If parsing fails, retry the call once. If it fails again, return 502 AI_BAD_RESPONSE.
- Do not hardcode or log the key. Do not return Gemini's raw error body to the client.

=====================================================
7. VALIDATION (api/_lib/validate.js) — the most important rule
=====================================================
The app's promise is that every quote is real. Enforce it here.
- Normalise the input and each quote: collapse whitespace, lowercase, trim, convert curly quotes to straight quotes.
- For each confirmed item: if its quote is NOT a substring of the normalised input, move it to unclear with why = "Quote could not be verified". Count it in meta.validation.demoted.
- For each unclear item: if its quote is not a substring, drop it. Count it in meta.validation.dropped.
- Compute start and end character positions of each quote in the ORIGINAL text, so the frontend can highlight without searching.
- Compute vague_terms positions the same way, using the input text, not the AI's wording.
- Checklist: keep only lines that correspond to a confirmed item. Drop everything else.
- Questions: sort by blocker_rank ascending. Derive tag: ranks 1-2 "Blocks start", rank 3 "Blocks estimate", ranks 4-5 "Nice to know".
- Assign stable ids (c1, u1, m1) so the frontend can track edits.

=====================================================
8. RULE-BASED FALLBACK (public/js/fallback.js, browser only)
=====================================================
Used when the API returns any error or times out, and always works offline.
- Split the text into sentences.
- A sentence is Confirmed if it contains a concrete deliverable, number, date, price, or named tool. Its quote is the sentence itself, so it passes validation.
- Words from the vague-word list become Unclear vague terms, each with a generic explanation and a clarifying question.
- Check the decision list. Any decision not found in the text goes to Missing.
- Set meta.source = "fallback".
- Show a banner: "Offline draft: AI analysis was unavailable, so this uses simple rules."

=====================================================
9. FRONTEND FLOW (public/js)
=====================================================
- api.js: analyzeRequest(text) sends POST /api/analyze with a 15-second timeout. Returns parsed JSON, or throws a typed error with the code.
- main.js: on "Forge brief", set status to "Forging...", call analyzeRequest. On success, render. On 429, show "Too many requests, try again in N seconds" with a countdown. On any other error, call fallback.js and show the banner.
- store.js: one state object { original, confirmed, unclear, missing, vagueTerms, checklist, questions, brief, meta, status }. All screens read from it. Nothing reads the DOM for state.
- render.js: redraws from the store.

=====================================================
10. SCREENS
=====================================================
1. Input: large textarea, live counter (x / 4000), "Forge brief" button. Include a short example button that fills in "We need a website for our startup, ASAP."
2. Review: three columns (Confirmed, Unclear, Missing). The original request appears beside them, with each quote highlighted inside it. Clicking an item scrolls to and highlights its quote.
3. Brief editor: every field is editable. Buttons: Copy brief (Markdown) and Copy checklist.
4. Client questions: checkboxes, reorder with up and down buttons, edit inline, "Copy selected" button.
5. Export: "Copy client summary" (short, polite, no internal notes) and "Copy full brief" (Markdown).
6. Status line shows "Forging..." while waiting, announced with aria-live.

=====================================================
11. DIFFERENTIATORS (build after the core works)
=====================================================
- Ambiguity Highlighter: vague words underlined inline in the original request, using the positions from the API. Hover shows why the word is vague and the clarifying question.
- Completeness Score: confirmed / (confirmed + missing) as a percentage bar. Show the formula on hover so it isn't a black box.
- Scope Creep Alert (scope.js, browser only): a second box for a later version of the request. Compare the two and flag new items not in the confirmed list as "New, not yet agreed". No extra API call.
- Blocker Ladder: questions shown as a ladder by tag (Blocks start, Blocks estimate, Nice to know).
- Evidence view: each item links back to its exact phrase in the original.
- Client reply preview: a short, friendly message with the top questions, ready to paste into email or WhatsApp.
- Offline-first: the fallback always works, so the demo never fails.
- Recent briefs: the last 5 are kept in the browser's localStorage. Nothing goes to the server. Add a "Clear history" button.

=====================================================
12. DESIGN
=====================================================
CSS variables in styles.css:
  --black-cherry: #3B0A1E   (base background)
  --vermillion:   #E34234   (primary action, Missing)
  --prussian:     #003153   (secondary surfaces, Unclear)
  --gold-ink:     #F4E3C1   (text on dark)
  --confirmed:    #2FBF8F   (Confirmed status only)

- Headings: Fraunces or Playfair Display. Body: Inter. Load from Google Fonts with system fallbacks.
- Header: "Brief Forge" wordmark with a small anvil or hammer icon.
- 3D background (scene.js): Three.js r128 from cdnjs. A slow field of translucent glowing spheres and ribbons in vermillion, prussian and black cherry, with gentle mouse parallax. Keep it behind the content at low opacity.
- Performance: fewer particles on mobile, pause when the tab is hidden, use a static CSS gradient when prefers-reduced-motion is set.
- Accessibility: WCAG AA contrast (check the vermillion and cherry combinations), visible focus rings, full keyboard navigation, labels on every input, aria-live on status messages.
- Responsive: works at 360px wide and on desktop.
- Micro-interaction: the "Forge brief" button plays a hammer-strike animation. The three review columns fade in one after another.

=====================================================
13. TESTING (complete before finishing)
=====================================================
Backend (curl or a test script):
- Empty text → 400. Non-POST → 405.
- Text over 4000 characters → 413.
- 11 requests in one minute from one IP → 429 on the 11th, with Retry-After.
- Remove GEMINI_API_KEY → 503, no stack trace.
- Invalid key → 502 AI_UPSTREAM, and the key never appears in the response.
- Simulate a response with a quote that is not in the input → the item is demoted or dropped, and meta.validation shows the count.

Frontend and integration:
- "We need a website for our startup, ASAP." → ASAP is flagged as vague. Page count, deadline, content owner and audience are Missing. Questions are ranked.
- "Build a modern website quickly." → "modern" and "quickly" are flagged. Missing items are listed. Checklist is empty or minimal.
- A complete request with page count, deadline, content owner and budget → high completeness score.
- Block the network in DevTools → the fallback runs and the banner shows.
- Force a timeout (set it very low) → the fallback runs.
- Copy brief, copy checklist and copy selected work in Chrome, Edge and Firefox.
- Edits to any item persist in the brief editor and in the copied output.
- Keyboard-only use works end to end. Screen reader announces "Forging..." and the result.

=====================================================
14. DELIVERABLES
=====================================================
- Working app deployed on Vercel as brief-forge, with a public link.
- README.md covering: what it does, setup, env variables, the API contract, how validation works, how the fallback works, how to run locally, and a note that the Gemini free tier has rate limits and may use prompts to improve Google's services (so users know what is sent).
- Demo script with three examples: one vague request, one half-complete request, and one later change that triggers the Scope Creep Alert.

=====================================================
15. BUILD ORDER
=====================================================
1. shared/contract.json, then the backend: rate limiter, gemini.js, validate.js, analyze.js. Test every backend case with curl.
2. Frontend shell: input screen, api.js, store.js, render the review from a real API response.
3. Fallback path and error banners.
4. Brief editor, questions, copy and export.
5. Differentiators (Ambiguity Highlighter, Completeness Score, Scope Creep Alert, and the rest).
6. 3D background and design polish.
7. Tests, README, deploy to Vercel, add env variables, redeploy, and check the live site.

Build the core workflow first. Improvements come second and polish comes last.
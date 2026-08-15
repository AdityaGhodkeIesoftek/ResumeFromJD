# CLAUDE.md

This file orients Claude Code (or any future contributor) working on **ATS Resume Tailor**.
Read this before making changes — several things here are non-obvious and have already
caused bugs once.

## What this is

A browser-only React app that tailors a resume to a job description using an LLM, without
inventing experience. Output is raw LaTeX (optionally built on a user-supplied
`.tex` template) plus a set of supporting reports (keyword match, missing skills, cover
letter, interview prep, LinkedIn About, resume score).

The component itself is still **one file**: `ATSResumeTailor.jsx` (~1250 lines) — it started
as a Claude.ai "artifact" and that's still the single source of truth for the UI. It runs
locally via a minimal Vite scaffold (`package.json`, `vite.config.js`, `index.html`,
`src/main.jsx`) that just imports and mounts `App` from that file — nothing in
`ATSResumeTailor.jsx` was restructured to add this, it's a thin wrapper around it.

Also deployed publicly (Vercel) as a portfolio piece — a static build of the same codebase,
no separate "demo mode" branch. See the API-access section immediately below for how public
deployment stays safe (bring-your-own-key) without needing a backend.

## API access: bring-your-own-key (public deploy), env vars (local dev)

This app has used five different API setups over its life — worth knowing the history so you
don't reintroduce an old assumption:

1. **Claude.ai artifact (original).** `fetch("https://api.anthropic.com/v1/messages")` worked
   with no `x-api-key` header — the artifact sandbox intercepted the call and injected auth.
2. **Local dev, Anthropic direct (briefly).** Once this became a real local project, that
   sandboxed auth stopped applying. The code was switched to read a key from Vite's env and
   call Anthropic directly, using the `anthropic-dangerous-direct-browser-access: true` header
   Anthropic requires for browser-origin calls.
3. **Local dev, Kimi direct (briefly).** The provider was switched from Anthropic to Moonshot
   AI's Kimi API entirely, single-provider, no fallback.
4. **Local dev, multi-provider with fallback (briefly).** Kimi's account hit an account/billing
   suspension (`429`, `exceeded_current_quota_error`) — real quota exhaustion, not a code bug.
   Rather than block on one provider, the app started trying a list of providers in order and
   falling back to the next on any failure.
5. **Bring-your-own-key, public deployment (current).** The app is deployed publicly (Vercel)
   as a portfolio piece. A public deploy can never bake in a real key — anyone with devtools
   could extract and abuse it — so `call*Once()` no longer reads `import.meta.env` itself.
   Every provider function takes an explicit `apiKey` parameter; `resolveApiKeys(userKeys)`
   resolves each provider's key from whatever the visitor typed into the Settings modal
   (persisted to `art_apiKeys` in their own browser, never sent anywhere but that provider's
   API) falling back to `import.meta.env.VITE_X_API_KEY` **purely as a local-dev convenience**.
   This is what the code does today — local dev and the public deploy are the same codebase,
   differing only in whether Vite env vars happen to be set at build time.

Each provider has its own `call*Once(system, messages, apiKey)` function that makes one HTTP
call and returns a normalized `{ text, truncated }`. **Never read `import.meta.env` inside a
`call*Once()` function** — always thread the resolved key through as a parameter; that's the
one rule that keeps local dev and the public BYOK deploy sharing the same code path correctly.

- `callKimiOnce()` — `https://api.moonshot.ai/v1/chat/completions`, `Authorization: Bearer`.
  **Confirmed working, no CORS restriction on browser-origin calls** — no special header
  needed, unlike Anthropic. Currently returns `429` / `exceeded_current_quota_error` (account
  billing, not a code or CORS issue) with the key in use as of this writing.
- `callGeminiOnce()` — `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key=...`,
  key as a query param, not a header. **Confirmed working end-to-end** — live-tested from
  inside the browser (both a raw `fetch` and the full `runAnalyze()` flow), no CORS
  restriction, real JSON responses parsed and rendered correctly.
- `callGroqOnce()` — `https://api.groq.com/openai/v1/chat/completions`, OpenAI-compatible, same
  shape as Kimi. **Confirmed working** — live-tested with a raw `fetch` from inside the browser,
  no CORS restriction, returned a real `200` response.
- `callNvidiaOnce()` — `https://integrate.api.nvidia.com/v1/chat/completions`, OpenAI-compatible
  (NVIDIA NIM, hosting `meta/llama-3.3-70b-instruct`). Free tier, no card required (~1000 signup
  credits, ~40 req/min per model — community-reported, not confirmed against NVIDIA's own
  pricing page, which wouldn't load when checked). Wired per NVIDIA's docs but **not yet
  exercised against a real key** — CORS behavior unconfirmed. Uses `max_tokens`, not
  `max_completion_tokens` — NIM proxies open models on standard inference servers rather than
  OpenAI's own API, so don't copy the Kimi/Groq param name here without checking.

Don't assume every LLM provider behaves like Anthropic (or like each other) here — check each
one directly rather than assuming a CORS block, or its absence, carries over.

`PROVIDERS` (array, in `callModelOnce()`) lists them in fallback order with a `keyName` per
entry: Kimi, then Gemini, then Groq, then NVIDIA NIM. `callModelOnce(system, messages, keys)`
tries each in turn, passing `keys[provider.keyName]` to `provider.call()`, and returns the
first success; a provider whose resolved key is empty throws immediately (`"no <Provider> API
key set"`) without making a network call, so an unconfigured provider costs nothing. If every
provider fails, it throws one combined error listing each provider's individual failure reason.
**To add another provider:** write a `call<Name>Once(system, messages, apiKey)` that returns
`{ text, truncated }` for that provider's actual response shape, add its key to
`resolveApiKeys()` and to the `userKeys`/`PROVIDER_KEY_INFO` shapes in the component, then add
one entry to `PROVIDERS`. **To reorder providers** (e.g. once you've confirmed Gemini, Groq, or
NVIDIA works and want it tried first): reorder the `PROVIDERS` array — don't reorder on a
guess, only after confirming a provider actually works.

**Why BYOK and not a backend proxy.** A backend proxy would hide the *owner's* key from the
client, but the owner would still pay for and bear abuse risk from every stranger who uses the
public demo — and this app has no backend at all today (would need a new serverless function,
rate limiting, monitoring). BYOK sidesteps all of that: the deployed site ships as a static
build with zero real keys anywhere in it, visitors bring their own free key, and each visitor's
"trial" genuinely runs on their own quota. This was a deliberate tradeoff, not the only valid
one — reconsider only if a frictionless no-key demo experience becomes more important than
zero cost/abuse exposure to the app's owner.

Setup for local dev:

1. Get a key from whichever provider(s) you want — platform.kimi.ai, aistudio.google.com/apikey,
   console.groq.com/keys, or build.nvidia.com. You don't need all four; unset keys are skipped.
2. Copy `.env.example` to `.env.local` at the project root and fill in whichever real key(s) you
   have:
   ```
   VITE_KIMI_API_KEY=sk-...
   VITE_GEMINI_API_KEY=...
   VITE_GROQ_API_KEY=gsk-...
   VITE_NVIDIA_API_KEY=nvapi-...
   ```
3. `.env.local` is already covered by `.gitignore` — never commit it. **Never put a real key
   in `.env.example` either** — that file is a committed template, not a secret store. (This
   happened once already — a real key ended up pasted directly into `.env.example`. It hadn't
   been pushed anywhere, but treat any key that touched a tracked-file path or a chat
   transcript as burned and rotate it.)
4. Restart `npm run dev` — Vite only reads env files at startup, not on hot reload.
5. `runAnalyze()`/`generateTab()` catch failures and surface `e.message` in the toast (truncated
   to ~140 chars), so a bad key, insufficient balance, or "all providers failed" shows up as
   readable text in the UI, not a silent failure. Both also short-circuit with "Add a free API
   key in Settings first" (and open the Settings modal) if `hasAnyKey` is false, instead of
   burning a round trip through every provider just to fail on missing keys.

**Deploying your own copy:** never set `VITE_KIMI_API_KEY`/`VITE_GEMINI_API_KEY`/
`VITE_GROQ_API_KEY`/`VITE_NVIDIA_API_KEY` as project environment variables in Vercel (or any
static host). Vite bakes `VITE_`-prefixed env vars into the public client bundle at build time
regardless of where they're configured — "environment variable" does not mean "server-side
secret" for a pure static site with no backend. Leaving them unset in the hosting provider's
dashboard is what makes BYOK actually safe; this was verified by building the bundle with no
`.env.local` present and grepping `dist/` for key-shaped strings (none found) rather than just
assumed. That check alone isn't sufficient, though — `resolveApiKeys()` also gates its
`.env.local` fallback behind `import.meta.env.DEV` specifically so a **local** `npm run build`
(run with `.env.local` present, which is the normal state of a dev machine) can't embed real
keys either. See "Known bugs already fixed" #5 below — this was caught by actually triggering
the failure, not by reasoning about it in the abstract.

Kimi, Groq, and NVIDIA NIM's request/response shape is OpenAI-style; Gemini's is its own shape
entirely. This matters if you ever touch the `call*Once()` functions:

- Kimi/Groq/NVIDIA: system prompt is the first entry in `messages`
  (`[{ role: "system", content: system }, ...messages]`), not a separate top-level field.
  Generated text is at `data.choices[0].message.content`. Truncation is
  `finish_reason === "length"`. Output token limit param name differs though: Kimi and Groq use
  `max_completion_tokens` (both mark `max_tokens` deprecated); NVIDIA NIM uses `max_tokens` (its
  own docs' example, not deprecated there) — don't assume this param name is universal across
  "OpenAI-compatible" providers, check each one.
- Gemini: system prompt is a separate top-level `systemInstruction: { parts: [{text}] }`
  field. Conversation turns use `role: "user" | "model"` (not `"assistant"`) inside a
  `contents` array of `{ role, parts: [{ text }] }`. Output token limit param is
  `generationConfig.maxOutputTokens`. Generated text is at
  `candidates[0].content.parts[].text` (parts is an array — join them). Truncation is
  `finishReason === "MAX_TOKENS"`.
- Current models: `kimi-k3`, `gemini-2.5-flash`, `llama-3.3-70b-versatile` (Groq),
  `meta/llama-3.3-70b-instruct` (NVIDIA NIM).

Every `call*Once()` throws on a non-2xx response (`<status>: <body>`) instead of quietly
returning something empty — `callModelOnce()` catches that per-provider and moves to the next
one, and if all fail, the aggregated error is what reaches the toast.

## Continuation logic (kept as a safety net, not the primary defense anymore)

Output token limit is `4096` across providers locally. A full one-page LaTeX resume comfortably
fits in that, so the continuation loop should rarely fire — but it's still there in
`callModel()` (the wrapper everything should call — never call `callModelOnce()` or a
provider's `call*Once()` directly) in case a very dense generation still runs long:

1. Sends the request via `callModelOnce()` (which itself tries providers in fallback order).
2. Checks `truncated`. If true, the response was cut off at the token limit.
3. Re-sends the conversation with the partial output appended as an assistant turn, plus a
   user turn asking it to continue exactly where it left off.
4. Repeats up to 6 times, concatenating raw text across calls.

Note: each continuation round re-runs the fallback order from the top, so if Kimi failed on
round 1 and Gemini answered, round 2 tries Kimi again before falling back to Gemini again. For
a hard-down provider this just costs one extra failed attempt per round — acceptable for now,
not worth adding "sticky" provider selection unless it becomes a real problem.

Anything you build that generates long content **must** go through `callModel()`, and any
parsing of its output must tolerate text that was assembled from multiple stitched-together
completions (it's fine — it's just concatenated strings — but don't assume a single clean
JSON blob if you're asking for JSON; the LaTeX tabs deliberately avoid JSON for this reason,
see below).

`callModel(system, userPrompt, keys, maxContinuations)` returns `{ text, provider }`, not a
bare string — `provider` is the label of whichever provider answered last (relevant for the
manifest, see below). Every call site does `const { text, provider } = await callModel(sys,
user, resolvedKeys)`; don't destructure it as if it were still a plain string, and don't forget
the `keys` argument — without it every provider's key resolves to empty and the call fails
immediately regardless of what's configured.

## Data model / localStorage keys

All persisted via `useLocalStorage` (debounced 300ms write), key prefix `art_`:

| key                  | shape                                                                                          | notes                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `art_theme`          | `"dark" \| "light"`                                                                            |                                                                                                                                               |
| `art_resume`         | string                                                                                          | plain text/markdown resume - defaults to `""`, see "No hardcoded personal data" below         |
| `art_jd`             | string                                                                                          | job description                                                                                                                               |
| `art_profile`        | `{ personal: {name,phone,email,linkedin,github,portfolio}, ...PROFILE_SECTIONS keys: string }` | Master Career Profile                                                                                                                         |
| `art_latexTemplate`  | string                                                                                          | defaults to `DEFAULT_LATEX_TEMPLATE`; user's own `.tex` source overrides it, see below         |
| `art_constraints`    | string                                                                                          | freeform rules, see below                                                                                                                     |
| `art_jdAnalysis`     | object (from model, JSON)                                                                      | company, role, requiredSkills, preferredSkills, responsibilities, keywords, softSkills, tools, frameworks, programmingLanguages, yearsExperience, niceToHave |
| `art_resumeAnalysis` | object (from model, JSON)                                                                      | atsScore, keywordMatchPct, experienceMatch, skillMatch, responsibilitiesMatch, missingKeywords, strongBullets, weakBullets                    |
| `art_outputs`        | `{ [tabId]: string }`                                                                          | generated content per tab                                                                                                                     |
| `art_changesByTab`   | `{ [tabId]: Array<{original,new,reason,keywordAdded,atsBenefit}> }`                            | only populated for `kind:"latex"` tabs                                                                                                        |
| `art_company`        | string                                                                                          | hiring company name — auto-filled from JD analysis, user-editable, drives filenames         |
| `art_role`           | string                                                                                          | job title — auto-filled from JD analysis, user-editable, drives filenames                    |
| `art_manifest`       | `Array<ManifestEntry>`                                                                        | one entry per generated `atsResume`/`coverLetter` output, see below                          |
| `art_apiKeys`        | `{ kimi, gemini, groq, nvidia: string }`                                                       | visitor-entered BYOK keys, see "API access" above — never synced anywhere but this browser    |

`PROFILE_SECTIONS` is the single source of truth for the Master Career Profile form — it
drives the left-panel UI, `compileProfile()`, and therefore what the model sees. Add a field
by adding one entry to that array; nothing else needs to change.

## Resume input: no hardcoded personal data, upload or paste

`art_resume` used to default to `SAMPLE_RESUME` — the app owner's actual resume, hardcoded as
the prefilled textarea content. That was fine for a local single-user tool but wrong for a
public multi-visitor deploy: every stranger who opened the site saw someone else's name and
work history by default. `SAMPLE_RESUME` was deleted entirely (not just unwired — grep for it
if you see it referenced anywhere, that means a revert half-happened). `art_resume` now
defaults to `""`, and `runAnalyze()`/`generateTab()`/`generateAll()` all short-circuit with
"Add your resume first" if it's empty, instead of silently sending an empty resume to the
model. **Don't reintroduce a hardcoded default resume of any kind** — if you need realistic
content for testing, paste it in manually or use a `.env.local`-gated dev-only seed, never a
value that ships to every visitor by default.

Resume Content (§1) accepts three input paths, all client-side, nothing ever uploaded to a
server (same privacy model as BYOK keys):

- **Paste** — the original textarea, unchanged.
- **Upload PDF/DOCX/TXT/MD** — `extractTextFromFile()` dispatches on file extension:
  `.pdf` → `extractTextFromPdf()` (pdf.js, page-by-page `getTextContent()`, joined), `.docx` →
  `extractTextFromDocx()` (`mammoth.extractRawText({ arrayBuffer })`), anything else → read as
  plain text via `file.text()`. Both `pdfjs-dist` and `mammoth` are **dynamically imported**
  (`await import(...)`) inside those functions, not imported at module scope — they're sizable
  (pdf.js alone is 1MB+) and this keeps them out of the initial bundle for the common case of a
  visitor who only ever pastes text. Confirmed via a real production build: the main entry
  chunk stayed ~215KB while pdf.js and mammoth each landed in their own separate lazy chunk,
  loaded only when a file is actually selected.
- `pdfjs-dist`'s `getDocument()` takes an options object (`{ data: arrayBuffer }` or
  `{ url }`), **not a bare string/buffer** — passing one directly throws
  `"expected either data, range, or url parameter"`. Confirmed by hitting this exact error
  while building the render-verification test for the default template below.
- `pdfjs-dist` had a real CVE in the version npm initially resolved
  (`>=5.6.83 <6.2.108`, arbitrary JS execution from a malicious PDF) — directly relevant here
  since visitors upload arbitrary PDFs. Pinned to `^6.2.108`. Re-check `npm audit` after any
  future `pdfjs-dist` version bump; don't let it silently drift back into the vulnerable range.
- `.tex` files are **not** accepted as resume content (raw LaTeX markup would confuse the
  analysis prompt, which expects prose) — a separate `.tex` upload exists for the LaTeX
  Template section instead (see below).

`DEFAULT_LATEX_TEMPLATE` (§2) replaces the old empty-string default for `art_latexTemplate`.
It's a single-column, standard-packages-only (`geometry`, `enumitem`, `titlesec`,
`hyperref` with `hidelinks`) resume template deliberately avoiding tables, multi-column
layouts, and icon fonts — those are common causes of garbled or dropped text in real ATS
parsers, which somewhat defeats the point of an *ATS* resume tool. **Verified by actually
compiling it**, not just eyeballed: downloaded `tectonic` (a self-contained LaTeX engine),
compiled the template to a real PDF, and rendered that PDF via `pdf.js` to confirm the visual
output — clean single-page layout, correct section rules and alignment, no compile errors past
harmless underfull-hbox warnings. If you edit this template, recompile and re-render it before
assuming it still works; a template that merely "looks right" as a string of LaTeX source has
a real chance of failing to compile. Section 2's badge distinguishes `"default template"`
(unchanged) / `"custom"` (edited or uploaded) / `"none"` by comparing against the constant
directly — a "Reset to default template" button restores it.

## Manifest / versioning

Added to solve a real pain point: regenerated resumes/cover letters had no naming scheme and
nothing tracked which version went to which employer, or what happened after. `art_manifest`
is a flat JSON array in localStorage (not SQLite, not a real file on disk — this is a
browser-only app with no filesystem access; see the API-access section above for the same
constraint applied to keys). Each entry:

```
{ id, timestamp, company, role, jdHash, outputId, filename, version, model, fitScore,
  appliedDate, response, outcome }
```

- **Scoped to `atsResume` and `coverLetter` only.** Those are the two outputs that actually go
  to an employer; the other tabs (keyword report, interview prep, etc.) can be regenerated
  freely while exploring without cluttering the manifest. If you want broader logging later,
  the hook point is the `if (id === "atsResume" || id === "coverLetter")` check in
  `generateTab()` — widen that condition, don't add a second logging path.
- **`filename`** is `company-role-YYYYMMDD-vN.{tex|md}`, built by `buildVersionedFilename()`
  (slugifies company/role, looks at prior manifest entries for the same
  company+role+outputId to pick the next `vN`). This is also what the Export modal and
  download button actually use now (`activeFilename` in the main render, replacing the old
  `${activeTab}.ext` default) — don't revert that wiring, it's the whole point of the scheme.
- **`company`/`role`** come from two new fields in the UI (§3, next to the JD textarea),
  auto-filled from the JD analysis call (extended to also return `company`/`role`) the first
  time they're empty, but always user-editable — JDs don't always state the company, and
  extraction can be wrong.
- **`jdHash`** is a cheap non-cryptographic fingerprint (`hashText()`) of the JD text, for
  future dedup/grouping — not currently surfaced in the UI, just recorded.
- **`model`** is `callModel()`'s returned `provider` field — which of Kimi/Gemini/Groq/NVIDIA
  actually produced that artifact, useful later if quality turns out to vary by provider.
- **`appliedDate`/`response`/`outcome`** are never set automatically — they're plain inputs in
  the Manifest modal (history icon in the header) the user fills in by hand after the fact.
  Don't try to infer these from anything; there's no signal in this app that an application
  was actually submitted or answered.
- Viewed/edited via the Manifest modal (`showManifest`), exported as raw JSON through the same
  `ExportModal` component the rest of the app uses (`showManifestExport`) — reuses the
  established copy/download/manual-textarea fallback rather than building new export logic.

## Prompt engine

- `buildSystemBase(constraints)` — the fixed truthfulness rule + the user's live
  **Constraints & Rules** text (§5 in the UI, `art_constraints`) appended verbatim. This is
  the closest thing this app has to its own CLAUDE.md — it's user-editable, shown live in
  the "Prompt Engine" modal, and injected into every generation call.
- `buildPrompts(outputId, ctx)` — builds `{system, user}` per output tab. Branches on
  `OUTPUT_TABS.find(o => o.id === outputId).kind`:
  - `kind: "latex"` (currently just `atsResume`) — instructs raw LaTeX only, then the exact
    marker `===CHANGES_JSON===` on its own line, then a JSON array of edits. Parsed by
    `parseLatexResponse()`, which splits on the marker rather than asking the model for one
    JSON blob — LaTeX is backslash-heavy and painful to keep valid inside a JSON string, so
    don't "simplify" this back into JSON-wrapped LaTeX.
  - `kind: "md"` (everything else) — plain markdown text, rendered by the hand-rolled
    `MarkdownView`.
- `OUTPUT_TABS` — the tab registry. Add a new output by adding one entry here (`id`, `label`,
  `icon`, `kind`) and one case in `buildPrompts()`. Toolbar, copy, export, and rendering are
  all generic and keyed off `kind` — you shouldn't need to touch the render tree.
- Current tabs: `atsResume` (latex), `keywordReport`, `missingSkillsReport`,
  `atsMatchReport`, `interviewQuestions`, `coverLetter`, `linkedinAbout`, `resumeScore` (all
  md). Recruiter/Hiring-Manager resume variants were deliberately removed — don't re-add
  without being asked.

## Rendering

No markdown or LaTeX library is used — both `MarkdownView` and `LatexView` are small
hand-rolled line-based renderers (regex-based highlighting for LaTeX, not a real parser).
This was a deliberate scope call for the artifact environment. Now that this project has a
bundler, swapping in `react-markdown` and a real LaTeX highlighter (e.g. `highlight.js`) is a
reasonable upgrade — just keep the "raw LaTeX, no PDF compile in-browser" behavior unless you
add a compile backend.

## Copy / export

Two things had to be worked around because this app can run inside sandboxed mobile
webviews (in-app browsers, etc.) where both fail **silently** — no exception, the click just
does nothing:

- **Clipboard**: try `navigator.clipboard.writeText`, fall back to a hidden
  `<textarea>` + `document.execCommand('copy')`.
- **Download**: try Blob + anchor `download` attribute, but always also offer
  `ExportModal` — a dialog with the raw content in a pre-selected, read-only textarea, so the
  user can manually select-all and copy/save no matter what the browser blocks. Treat this
  modal as the guaranteed-to-work path, not a last resort — the buttons above it are best
  -effort.

Any new export feature should keep this same three-tier fallback shape.

## Known bugs already fixed — don't reintroduce

1. **JSX attribute quoting**: a `subtitle='...'` string containing `isn't` closed the
   attribute early at the apostrophe and broke the whole file's parse. Always use
   double-quoted JSX attributes for any string that might contain an apostrophe (or escape
   it) — this app has a lot of user-facing copy with contractions.
2. **Silent truncation**: don't call `callModelOnce()` or a provider's `call*Once()` directly
   from feature code. Always go through `callModel()`.
3. **Silent copy/download failure**: don't remove the `ExportModal` fallback when touching
   the toolbar.
4. **Silent/generic API failures**: don't swallow errors in `runAnalyze()`/`generateTab()`
   catch blocks with a static string — surface `e.message` (truncated) in the toast so key,
   network, and rate-limit errors are distinguishable from each other.
5. **Real API keys embedded in a local production build.** `resolveApiKeys()` used to fall
   back to `import.meta.env?.VITE_KIMI_API_KEY` etc. unconditionally. Caught by actually
   running `npm run build` locally with `.env.local` present (the normal state of a dev
   machine) and grepping `dist/` for the real key strings — they were there, embedded as
   literal fallback values, regardless of what gets configured in any hosting provider's
   dashboard. Fixed by gating each fallback behind `import.meta.env.DEV ? ... : undefined`
   (see the comment on `resolveApiKeys()`) so Vite's dead-code elimination strips the whole
   branch from any production build. **If you touch `resolveApiKeys()`, rebuild locally with
   `.env.local` present and grep `dist/` for the real key strings before trusting it** — this
   is a case where the bug is invisible until you specifically go looking for it in the built
   output, not something a code review or the dev server would ever surface.

## Theme: light is now a black/white paper-ink palette, not cream+blue

`THEMES.light` was redesigned to a strict black-and-white palette: paper-toned grained
background (`#EAEAE5`), near-black text/accent (`#111111`), no blue tint anywhere - `accent`
now equals `text` (black), so primary buttons render as solid black with paper-colored labels.
`art_theme` now defaults to `"light"` (was `"dark"`) so this is what new visitors see.
`THEMES.dark` is unchanged from the original blue-tinted dark theme - this redesign only
touched light. `success`/`warn`/`danger` were deliberately kept in color (not desaturated) in
both themes - they carry real functional meaning (ATS score quality, error/success state) and
graying them out would hurt at-a-glance readability of the score rings and toasts.

The paper grain (`.paper-grain` class + `::before` pseudo-element in the `<style>` block) is
applied **per-panel** (header, InputsPanel, OutputPanel, AnalysisPanel), not on the root
container. This was a real bug caught by testing, not assumed: the root's children (header bar,
3-column panels) each paint their own opaque `background: t.surface`/`t.bg`, so a root-level
`::before` overlay sits completely hidden behind them - computed styles showed the correct
opacity/blend-mode, but nothing rendered on screen anywhere. If you add a new full-width/height
panel with its own solid background in the light theme, it needs its own `paper-grain`
className too, or it'll show as a flat gap in the texture. The grain SVG uses
`feColorMatrix type="saturate" values="0"` to force true greyscale output - feTurbulence
produces per-channel RGB noise by default, which showed as faint color speckle at the opacity
needed for the grain to actually be visible (verified by zooming into a screenshot crop, not
just reading the CSS).

Two hardcoded hex values (`#0A0D13`, the old dark-theme bg) were fixed to reference `t.bg`
dynamically while touching this area - `PrimaryButton`'s enabled-state text color and the
header logo's icon color. Both need to track whichever theme's bg color is currently active
(text/icon sits on the accent-colored surface, which needs bg-colored content for contrast in
both themes) - don't hardcode a hex here again if you touch these two spots.

## Mobile layout

Breakpoint is 880px (`useIsMobile`). Above it: fixed 3-column resizable desktop layout
(`leftW`/`rightW` state + drag handles). Below it: only one of
`InputsPanel` / `OutputPanel` / `AnalysisPanel` is mounted at a time, switched by a bottom
tab bar (`mobileView` state). Text inputs use `fontSize: 16` on mobile specifically to stop
iOS Safari auto-zooming on focus — don't drop that when touching `TArea`/`Field`.

## Explicitly not implemented yet

- No PDF rendering/compilation of LaTeX in-browser (would need a compile service — e.g. a
  hosted `pdflatex`/`tectonic` endpoint).
- No DOCX export.
- No backend at all — deliberately. The public deployment solves the "don't expose real keys"
  problem via bring-your-own-key instead of a backend proxy (see the API-access section above
  for why). A backend would only be worth adding if the goal shifts to a frictionless no-key
  demo experience where the owner accepts paying for/rate-limiting stranger usage.
- No automated tests.
- No TypeScript despite the original spec — kept plain `.jsx` since the component was built
  as a Claude.ai artifact; nothing stops adding TS now that there's a real bundler, but it
  hasn't been done.
- No Tailwind/shadcn despite the original spec — styling is inline `style={{}}` objects
  driven by the `THEMES.dark` / `THEMES.light` token objects passed around as `t`. Don't
  hardcode hex colors in new UI — add a semantic token to `THEMES` instead.

## Conventions to follow when extending

- New output tab → one `OUTPUT_TABS` entry + one `buildPrompts()` case. Nothing else.
- New profile field → one `PROFILE_SECTIONS` entry.
- New hard rule the model must always follow → belongs in the user-editable
  `art_constraints` text, not hardcoded into `buildSystemBase()`.
- New colors/typography → extend `THEMES`, consume via the `t` prop — never inline a raw hex
  value in a component.
- Any model call → through `callModel()`, never the raw fetch or a provider's `call*Once()`.

## Files

- `ATSResumeTailor.jsx` — the entire app (component, theme, prompt engine, API calls).
  Still the single source of truth; not split up yet.
- `src/main.jsx` — Vite entry point, just mounts `App` from `ATSResumeTailor.jsx`.
- `index.html`, `vite.config.js`, `package.json` — minimal Vite scaffold, `npm run dev` to
  run locally.
- `.env.example` — template for `VITE_KIMI_API_KEY` / `VITE_GEMINI_API_KEY` /
  `VITE_GROQ_API_KEY` / `VITE_NVIDIA_API_KEY`; copy to `.env.local` (gitignored) with whichever
  real key(s) you have.
  Never put a real key in `.env.example` itself.
- `README.md` — user/portfolio-facing project description; keep this and this CLAUDE.md in
  sync when the architecture changes (README explains *what* and *why* for visitors, this file
  explains *how* and *don't-break-this* for contributors — don't duplicate content wholesale
  between them, but don't let one silently go stale while the other gets updated either).
- `docs/screenshot.png` — README hero image. Regenerate if the UI changes meaningfully enough
  that the screenshot stops matching reality.

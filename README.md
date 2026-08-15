# ATS Resume Tailor

A browser-only React app that tailors a resume to a job description using an LLM — without
inventing experience. It extracts what a JD actually requires, scores your resume against it,
and generates a keyword-optimized version (plus a cover letter, interview prep, LinkedIn
summary, and more) grounded only in what you actually provide.

**Live demo:** https://resumetemplatefromjd.vercel.app/

![ATS Resume Tailor screenshot](docs/screenshot.png)

## Try it

Two things every visitor needs, both self-service:

1. **Your resume.** Upload a PDF, DOCX, or text file (parsed entirely in your browser — never
   uploaded anywhere) or just paste it in. Nothing is pre-filled with anyone else's resume.
2. **An API key.** This is a **bring-your-own-key** demo — no AI provider keys ship with the
   site. Open Settings (key icon, top right), paste a free key from any one of Gemini, Groq,
   NVIDIA NIM, or Kimi. Stored only in your browser's `localStorage`, sent directly to that
   provider's API — never to any server this project controls. [Gemini's key](https://aistudio.google.com/apikey)
   is the fastest to get (just a Google account, no card).

## What it does

- **JD analysis** — extracts required/preferred skills, responsibilities, ATS keywords, and
  the company/role, straight from a pasted job description.
- **Resume scoring** — rates your current resume against that JD (ATS score, keyword match,
  experience/skill/responsibility match) and flags weak bullets with reasons.
- **Tailored generation** — rewrites your resume as raw LaTeX using a built-in, clean,
  ATS-friendly template (single-column, no tables, no icon fonts — the layout choices that
  routinely garble real ATS parsers), or reuses your own uploaded/pasted `.tex` template
  exactly, only touching the text. Also generates a keyword report, missing-skills report,
  interview prep, cover letter, LinkedIn About, and an overall resume score — each grounded
  only in your actual resume and an optional "Master Career Profile" of extra truthful facts.
- **Versioned output** — every generated resume/cover letter is auto-named
  `company-role-YYYYMMDD-vN` and logged to an Application Manifest you can annotate with
  applied date, response, and outcome after the fact.

## Engineering notes worth reading

- **Multi-provider fallback, no single point of failure.** Generation tries Kimi, then Gemini,
  then Groq, then NVIDIA NIM in order — if one is down, rate-limited, or out of quota, it falls
  back automatically instead of failing the request. Built after Kimi's account hit a real
  billing suspension mid-project; rather than patch around one provider, the app now treats
  "which LLM answers" as an implementation detail the user never has to think about.
- **Security-first public deployment.** This app calls LLM APIs directly from the browser (no
  backend). Baking a personal API key into a public bundle would let anyone extract and abuse
  it — so the public deployment ships with zero keys and requires visitors to bring their own,
  stored client-side only. Verified by building the production bundle and grepping the output
  for key-shaped strings, not just asserted.
- **Honest failure surfacing.** Every provider call throws real, specific errors (bad key, rate
  limit, insufficient balance) that reach the UI verbatim instead of a generic "something went
  wrong" — this was a deliberate fix after an earlier version swallowed API errors into
  unhelpful static toasts.

## Tech stack

React 18 + Vite, no backend, no database. Styling is hand-rolled inline styles (no
Tailwind/CSS framework) driven by a theme-token system. Markdown and LaTeX rendering are small
hand-written line-based renderers — no `react-markdown`, no LaTeX parser library. Resume file
parsing uses `pdf.js` (PDF) and `mammoth` (DOCX), both lazy-loaded on demand so pasting text
never costs a visitor that bundle weight.

## Run it locally

```bash
npm install
cp .env.example .env.local   # optional - see below
npm run dev
```

Local dev can optionally use `.env.local` with your own keys (`VITE_KIMI_API_KEY`,
`VITE_GEMINI_API_KEY`, `VITE_GROQ_API_KEY`, `VITE_NVIDIA_API_KEY`) so you don't have to enter
them in the Settings UI every time — see `.env.example`. This file is gitignored and never
read in the deployed build unless you explicitly set those variables in your hosting
provider's dashboard, which you should not do for a public deployment (see below).

## Deploying your own copy

Static build, deploys anywhere that serves a `dist/` folder (Vercel, Netlify, GitHub Pages,
Cloudflare Pages). **Do not set any `VITE_*_API_KEY` environment variable in your hosting
provider's project settings** — Vite inlines `VITE_`-prefixed env vars into the public client
bundle at build time, so "environment variable" does not mean "secret" here. Leaving them
unset is what makes the bring-your-own-key model actually safe.

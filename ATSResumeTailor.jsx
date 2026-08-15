import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Sun, Moon, FileText, Users, Briefcase, Tags, AlertTriangle, Target,
  MessageCircle, Mail, Linkedin, Gauge, Copy, ChevronDown,
  ChevronRight, Sparkles, Loader2, Check, Terminal, BarChart3,
  Wand2, GitBranch, X, RefreshCw, FileDown, Code2,
  Sliders, ListChecks, Info, History, Key, ExternalLink, Upload,
} from "lucide-react";

/* ============================================================================
   ATS RESUME TAILOR
   Browser-only React app that tailors a resume to a job description using
   only truthful, user-supplied information. Resume output is raw LaTeX,
   optionally built from the user's own .tex template so the design never
   changes. A "Constraints & Rules" block (like a CLAUDE.md for your resume)
   is injected into every generation. No backend. Responsive down to mobile.
============================================================================ */

/* ---------------------------------- THEME ---------------------------------- */

const THEMES = {
  dark: {
    bg: "#0A0D13", surface: "#11151D", surface2: "#161B25", surface3: "#1D2430",
    border: "#232B38", borderLight: "#303B4C",
    text: "#E7EAF1", textDim: "#8E99AD", textFaint: "#565F70",
    accent: "#6C8CFF", accentSoft: "#1B2440", accentText: "#AEC0FF",
    success: "#34D399", successSoft: "#0F2A22", warn: "#FBBF24", warnSoft: "#2E2410",
    danger: "#F87171", dangerSoft: "#301419",
  },
  light: {
    // Black/white/paper palette: grained paper-toned background, black text/accent, neutral
    // greys - no blue tint. success/warn/danger stay in color deliberately (not desaturated) -
    // they carry real functional meaning (ATS score quality, error/success state) and
    // stripping them to grey would hurt at-a-glance readability of the score rings/toasts.
    bg: "#EAEAE5", surface: "#F5F5F1", surface2: "#EFEFEA", surface3: "#E3E3DD",
    border: "#D4D4CD", borderLight: "#C0C0B7",
    text: "#111111", textDim: "#5C5C55", textFaint: "#8A8A81",
    accent: "#111111", accentSoft: "#E3E3DD", accentText: "#111111",
    success: "#0F9D67", successSoft: "#E4F7EE", warn: "#B45309", warnSoft: "#FCF0DC",
    danger: "#DC2626", dangerSoft: "#FBE7E7",
  },
};

const FONT_IMPORT = `@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap');`;

/* -------------------------------- STORAGE HOOK ------------------------------ */

function useLocalStorage(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    }, 300);
    return () => clearTimeout(t);
  }, [key, value]);
  return [value, setValue];
}

function useIsMobile(breakpoint = 880) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < breakpoint : false
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < breakpoint);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [breakpoint]);
  return isMobile;
}

/* ------------------------------- LLM PROVIDERS -------------------------------- */

// Bring-your-own-key model: every provider call takes an explicit apiKey param
// instead of reading import.meta.env directly, because this app is deployed
// publicly with NO real keys baked into the bundle - resolveApiKeys() sources
// each key from whatever the visitor typed into Settings (persisted only in
// their own browser), falling back to import.meta.env.VITE_X_API_KEY purely as
// a local-dev convenience (never set in the production/Vercel build - see
// CLAUDE.md). Never read import.meta.env inside these call*Once() functions
// directly; always thread the resolved key through as a parameter.
//
// callModelOnce() tries each provider in order and falls back to the next on any
// failure (missing key, network error, non-2xx response), so generation keeps
// working as long as at least one configured provider is up. Every provider
// normalizes to the same { text, truncated } shape so the continuation loop in
// callModel() doesn't need to know which one answered.
//
// Kimi is confirmed via live testing to allow direct browser calls with no CORS
// block. Gemini and Groq are wired per their published API docs but not yet
// exercised against a real key - if one misbehaves, check request/response shape
// against current docs before assuming the fallback logic itself is broken.

// The import.meta.env.DEV ternaries below are load-bearing, not decorative: Vite
// replaces import.meta.env.X with a literal string at build time regardless of
// whether the branch is reachable, so an ungated `import.meta.env.VITE_KIMI_API_KEY`
// reference would embed the real key text into the source the minifier sees even
// in a production build. Gating each behind `import.meta.env.DEV ? ... : undefined`
// means the DEV check itself gets replaced with the literal `false` for a `vite
// build`, letting the minifier's dead-code elimination drop the whole branch -
// so the key text never survives into dist/ even if .env.local is sitting right
// next to the project when someone runs `npm run build` locally. Confirmed by
// actually building with .env.local present and grepping dist/ for the real key
// strings (found them before this fix, confirmed gone after) - don't "simplify"
// this back to a plain `||` fallback without re-verifying the same way.
function resolveApiKeys(userKeys) {
  return {
    kimi: userKeys?.kimi || (import.meta.env.DEV ? import.meta.env.VITE_KIMI_API_KEY : undefined) || "",
    gemini: userKeys?.gemini || (import.meta.env.DEV ? import.meta.env.VITE_GEMINI_API_KEY : undefined) || "",
    groq: userKeys?.groq || (import.meta.env.DEV ? import.meta.env.VITE_GROQ_API_KEY : undefined) || "",
    nvidia: userKeys?.nvidia || (import.meta.env.DEV ? import.meta.env.VITE_NVIDIA_API_KEY : undefined) || "",
  };
}

async function callKimiOnce(system, messages, apiKey) {
  if (!apiKey) throw new Error("no Kimi API key set");
  const response = await fetch("https://api.moonshot.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "kimi-k3",
      max_completion_tokens: 4096,
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  const data = await response.json();
  const choice = data.choices?.[0];
  return { text: choice?.message?.content || "", truncated: choice?.finish_reason === "length" };
}

async function callGeminiOnce(system, messages, apiKey) {
  if (!apiKey) throw new Error("no Gemini API key set");
  const model = "gemini-2.5-flash";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: { maxOutputTokens: 4096 },
      }),
    }
  );
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  const data = await response.json();
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts || []).map((p) => p.text || "").join("");
  return { text, truncated: candidate?.finishReason === "MAX_TOKENS" };
}

async function callGroqOnce(system, messages, apiKey) {
  if (!apiKey) throw new Error("no Groq API key set");
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      max_completion_tokens: 4096,
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  const data = await response.json();
  const choice = data.choices?.[0];
  return { text: choice?.message?.content || "", truncated: choice?.finish_reason === "length" };
}

async function callNvidiaOnce(system, messages, apiKey) {
  if (!apiKey) throw new Error("no NVIDIA API key set");
  const response = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "meta/llama-3.3-70b-instruct",
      max_tokens: 4096,
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  const data = await response.json();
  const choice = data.choices?.[0];
  return { text: choice?.message?.content || "", truncated: choice?.finish_reason === "length" };
}

// Fallback order. Kimi first since it's the confirmed-working provider - move a
// provider up this list once you've verified it works, don't reorder on a guess.
// keyName selects which field of the resolved keys object each provider reads.
const PROVIDERS = [
  { label: "Kimi", keyName: "kimi", call: callKimiOnce },
  { label: "Gemini", keyName: "gemini", call: callGeminiOnce },
  { label: "Groq", keyName: "groq", call: callGroqOnce },
  { label: "NVIDIA NIM", keyName: "nvidia", call: callNvidiaOnce },
];

async function callModelOnce(system, messages, keys) {
  const failures = [];
  for (const provider of PROVIDERS) {
    try {
      const result = await provider.call(system, messages, keys[provider.keyName]);
      return { ...result, provider: provider.label };
    } catch (e) {
      failures.push(`${provider.label}: ${String(e?.message || e).slice(0, 160)}`);
    }
  }
  throw new Error(`All providers failed - ${failures.join(" | ")}`);
}

/**
 * A full resume/report can still exceed the output token limit in one response.
 * This wraps the call so that whenever the model gets cut off mid-output
 * (truncated === true), it automatically asks the model to continue exactly
 * where it left off and stitches the pieces back together, instead of silently
 * returning a truncated document. Returns which provider answered (the last one
 * to respond, if continuation spanned more than one round) so callers can tag
 * generated output with its source. `keys` must be pre-resolved via
 * resolveApiKeys() - this function doesn't touch import.meta.env itself.
 */
async function callModel(system, userPrompt, keys, maxContinuations = 6) {
  let messages = [{ role: "user", content: userPrompt }];
  let fullText = "";
  let lastProvider = null;
  for (let i = 0; i <= maxContinuations; i++) {
    const { text, truncated, provider } = await callModelOnce(system, messages, keys);
    lastProvider = provider;
    fullText += text;
    if (!truncated) break;
    messages = [
      ...messages,
      { role: "assistant", content: text },
      {
        role: "user",
        content:
          "Continue exactly where you left off, mid-token if needed. Do not repeat any text you already wrote, do not restart, do not add commentary - just output the rest of the content.",
      },
    ];
  }
  return { text: fullText, provider: lastProvider };
}

function parseJSONLoose(text) {
  if (!text) return null;
  try {
    const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
    const start = cleaned.indexOf("{");
    const startArr = cleaned.indexOf("[");
    let s = start;
    if (startArr !== -1 && (start === -1 || startArr < start)) s = startArr;
    const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
    const slice = s !== -1 && end !== -1 ? cleaned.slice(s, end + 1) : cleaned;
    return JSON.parse(slice);
  } catch {
    return null;
  }
}

/* --------------------------- MANIFEST / VERSIONING --------------------------- */

function slugify(s) {
  return (s || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "untitled";
}

/** Cheap non-cryptographic fingerprint, just to group/dedupe manifest entries by JD text. */
function hashText(s) {
  let h = 0;
  const str = s || "";
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

/** company-role-YYYYMMDD-vN, versioned against prior manifest entries for the same
 * company+role+output so regenerating the same application bumps the version
 * instead of colliding or requiring the user to name it themselves. */
function buildVersionedFilename(companyName, roleName, outputId, ext, manifest) {
  const companySlug = slugify(companyName);
  const roleSlug = slugify(roleName);
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const priorVersions = manifest
    .filter((e) => e.outputId === outputId && slugify(e.company) === companySlug && slugify(e.role) === roleSlug)
    .map((e) => e.version || 0);
  const version = (priorVersions.length ? Math.max(...priorVersions) : 0) + 1;
  return { filename: `${companySlug}-${roleSlug}-${date}-v${version}.${ext}`, version };
}

/** Resume-type outputs come back as raw LaTeX + a delimiter + a JSON changes array. */
function parseLatexResponse(text) {
  const marker = "===CHANGES_JSON===";
  let latex = text || "";
  let changes = [];
  if (latex.includes(marker)) {
    const [a, b] = latex.split(marker);
    latex = a;
    changes = parseJSONLoose(b) || [];
  }
  latex = latex
    .replace(/^```(latex|tex)?\n?/i, "")
    .replace(/```$/, "")
    .trim();
  return { latex, changes };
}

/* ---------------------------- MASTER PROFILE SCHEMA -------------------------- */

const PROFILE_SECTIONS = [
  { key: "summary", label: "Professional Summary" },
  { key: "skills", label: "Skills (general)" },
  { key: "workExperience", label: "Work Experience" },
  { key: "projects", label: "Projects" },
  { key: "education", label: "Education" },
  { key: "certifications", label: "Certifications" },
  { key: "achievements", label: "Achievements" },
  { key: "awards", label: "Awards" },
  { key: "publications", label: "Publications" },
  { key: "leadership", label: "Leadership" },
  { key: "volunteer", label: "Volunteer Work" },
  { key: "openSource", label: "Open Source" },
  { key: "hackathons", label: "Hackathons" },
  { key: "tools", label: "Tools" },
  { key: "frameworks", label: "Frameworks" },
  { key: "programmingLanguages", label: "Programming Languages" },
  { key: "cloud", label: "Cloud" },
  { key: "devops", label: "DevOps" },
  { key: "testing", label: "Testing" },
  { key: "automation", label: "Automation" },
  { key: "database", label: "Database" },
  { key: "architecture", label: "Architecture" },
  { key: "softSkills", label: "Soft Skills" },
  { key: "behavioralStories", label: "Behavioral Stories (STAR)" },
  { key: "metrics", label: "Metrics" },
  { key: "accomplishments", label: "Accomplishments" },
  { key: "interestingProblems", label: "Interesting Problems Solved" },
  { key: "careerGoals", label: "Career Goals" },
];

const EMPTY_PROFILE = {
  personal: { name: "", phone: "", email: "", linkedin: "", github: "", portfolio: "" },
  ...Object.fromEntries(PROFILE_SECTIONS.map((s) => [s.key, ""])),
};

const DEFAULT_CONSTRAINTS = `1. The final resume must fit on exactly one page - no exceptions.
2. If a LaTeX template is supplied, preserve its structure, packages, commands, geometry, fonts, and colors exactly. Only edit the text inside existing commands/environments - never redesign it.
3. Never state anything that is not literally true or not present in the current resume or master career profile. If the job wants something that's missing, flag it as a gap - do not invent it.
4. Never change dates, job titles, employers, degrees, or contact information.
5. Keep section order the same as the template/current resume unless reordering is clearly justified and still truthful.
6. Prefer strong, specific, metric-based language already present in the source material over vague or generic claims.
7. Do not add sections that don't already exist in the template or resume.
8. Do not escape/break LaTeX syntax - the output must compile as-is with pdflatex.`;

/** Generic, ATS-friendly default LaTeX template - single-column, no tables, no
 * icons/graphics, no multicol, standard packages only (compiles with plain
 * pdflatex, no xelatex/fontspec). Multi-column layouts, icon fonts, and tables
 * are common causes of garbled or dropped text in real ATS parsers, so this
 * template deliberately avoids all three. Used as art_latexTemplate's default
 * value - every user gets this structure unless they paste their own .tex. */
const DEFAULT_LATEX_TEMPLATE = `\\documentclass[10pt,letterpaper]{article}

\\usepackage[margin=0.75in]{geometry}
\\usepackage[T1]{fontenc}
\\usepackage{enumitem}
\\usepackage{titlesec}
\\usepackage[hidelinks]{hyperref}

\\pagestyle{empty}
\\setlist[itemize]{noitemsep, topsep=0pt, leftmargin=*}
\\titleformat{\\section}{\\bfseries\\large}{}{0em}{}[\\titlerule]
\\titlespacing{\\section}{0pt}{8pt}{4pt}

\\newcommand{\\resumeSubheading}[4]{
  \\textbf{#1} \\hfill #2 \\\\
  \\textit{#3} \\hfill \\textit{#4} \\\\[2pt]
}

\\begin{document}

\\begin{center}
  {\\LARGE \\textbf{Your Name}} \\\\[2pt]
  Phone Number \\; $\\vert$ \\; your.email@example.com \\; $\\vert$ \\; City, State \\; $\\vert$ \\; linkedin.com/in/yourprofile
\\end{center}

\\section*{Professional Summary}
One to three sentences summarizing years of experience, core specialization, and top strengths relevant to the target role.

\\section*{Skills}
\\textbf{Category:} Skill, Skill, Skill \\\\
\\textbf{Category:} Skill, Skill, Skill

\\section*{Experience}
\\resumeSubheading{Job Title}{Start -- End}{Company Name}{Location}
\\begin{itemize}
  \\item Accomplishment-focused bullet with a measurable result.
  \\item Accomplishment-focused bullet with a measurable result.
\\end{itemize}

\\section*{Education}
\\resumeSubheading{Degree, Major}{Graduation Year}{Institution Name}{Location}

\\section*{Projects}
\\textbf{Project Name} -- One-line description of what it does and the impact or technologies used.

\\end{document}
`;

/* --------------------------------- FILE PARSING ------------------------------- */

// pdfjs-dist and mammoth are both sizable (pdf.js especially, ~1MB+), so they're
// dynamically imported here rather than at module scope - visitors who only ever
// paste resume text never pay for either bundle. All parsing happens entirely in
// the browser; the file is never uploaded anywhere, same privacy model as BYOK keys.

async function extractTextFromPdf(file) {
  const pdfjsLib = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data }).promise;
  let text = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((item) => item.str).join(" ") + "\n\n";
  }
  return text.trim();
}

async function extractTextFromDocx(file) {
  const mammoth = await import("mammoth");
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value.trim();
}

/** Dispatches on file extension; anything not .pdf/.docx is read as plain text
 * (covers .txt, .md, and reasonable fallback for unrecognized extensions). */
async function extractTextFromFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return extractTextFromPdf(file);
  if (name.endsWith(".docx")) return extractTextFromDocx(file);
  return file.text();
}

/* ---------------------------------- OUTPUT TABS ------------------------------ */

const OUTPUT_TABS = [
  { id: "atsResume", label: "ATS Resume", icon: FileText, kind: "latex" },
  { id: "keywordReport", label: "Keyword Report", icon: Tags, kind: "md" },
  { id: "missingSkillsReport", label: "Missing Skills", icon: AlertTriangle, kind: "md" },
  { id: "atsMatchReport", label: "ATS Match Report", icon: Target, kind: "md" },
  { id: "interviewQuestions", label: "Interview Prep", icon: MessageCircle, kind: "md" },
  { id: "coverLetter", label: "Cover Letter", icon: Mail, kind: "md" },
  { id: "linkedinAbout", label: "LinkedIn About", icon: Linkedin, kind: "md" },
  { id: "resumeScore", label: "Resume Score", icon: Gauge, kind: "md" },
];

const RESUME_FOCUS = {
  atsResume: "Prioritize maximum ATS keyword density while remaining fully truthful and natural-sounding.",
};

/** Bring-your-own-key signup info shown in the Settings modal. Gemini listed
 * first as the recommended pick - fastest free signup, just a Google account,
 * no card. Doesn't affect PROVIDERS fallback order, only display order here. */
const PROVIDER_KEY_INFO = [
  { keyName: "gemini", label: "Gemini (Google)", url: "https://aistudio.google.com/apikey", note: "Recommended — free, fastest signup, just needs a Google account" },
  { keyName: "groq", label: "Groq", url: "https://console.groq.com/keys", note: "Free tier, fast inference" },
  { keyName: "nvidia", label: "NVIDIA NIM", url: "https://build.nvidia.com/", note: "Free tier, no card required" },
  { keyName: "kimi", label: "Kimi (Moonshot AI)", url: "https://platform.kimi.ai/", note: "" },
];

function buildSystemBase(constraints) {
  return (
    "You are an expert ATS recruiter. Tailor content using ONLY the information supplied below (current resume + master career profile). " +
    "Never invent employers, titles, dates, projects, metrics, or skills that are not present in the source material. " +
    "You may rewrite, reorder, expand emphasis, and naturally weave in relevant keywords already implied by the candidate's real, documented experience. " +
    "If something the job requires is missing from the source material, do not invent it - flag it as a gap instead.\n\n" +
    "ADDITIONAL RULES YOU MUST FOLLOW EXACTLY:\n" + (constraints || "(none specified)")
  );
}

function buildPrompts(outputId, ctx) {
  const { resume, profileText, jd, jdAnalysis, resumeAnalysis, latexTemplate, constraints } = ctx;
  const base =
    `CURRENT RESUME (plain text):\n${resume || "(none provided)"}\n\n` +
    `MASTER CAREER PROFILE (extra truthful facts not necessarily in the resume):\n${profileText || "(none provided)"}\n\n` +
    `JOB DESCRIPTION:\n${jd || "(none provided)"}\n\n` +
    `JD ANALYSIS (JSON):\n${JSON.stringify(jdAnalysis || {})}\n\n` +
    `RESUME ANALYSIS (JSON):\n${JSON.stringify(resumeAnalysis || {})}`;

  const tab = OUTPUT_TABS.find((o) => o.id === outputId);
  const sys = buildSystemBase(constraints);

  if (tab?.kind === "latex") {
    const templateBlock = latexTemplate?.trim()
      ? `LATEX TEMPLATE (use as the exact document structure and design - do not change packages, commands, geometry, fonts or colors, only the text content inside them):\n${latexTemplate}`
      : `LATEX TEMPLATE: (none supplied - generate a clean, ATS-friendly, single-page LaTeX resume using only standard, widely-available packages so it compiles with plain pdflatex.)`;
    return {
      system: sys + " Output raw LaTeX source only for the resume part - no markdown, no code fences, no commentary before or after.",
      user:
        `${base}\n\n${templateBlock}\n\n` +
        `TASK: ${RESUME_FOCUS[outputId]} The document must compile to exactly one page.\n` +
        `Output the raw LaTeX source code only (starting from \\documentclass or matching the template exactly if one was supplied). ` +
        `Then, on its own line, output the exact marker ===CHANGES_JSON=== followed by ONLY a JSON array of up to 6 objects ` +
        `{"original":"short original snippet","new":"short rewritten snippet","reason":"why","keywordAdded":"keyword or empty string","atsBenefit":"1 short sentence"} describing your most impactful edits.`,
    };
  }

  switch (outputId) {
    case "keywordReport":
      return {
        system: "You are an ATS keyword auditor. Respond with a markdown table only, no preamble.",
        user: `${base}\n\nProduce a markdown table with columns: Keyword | Present in Resume | Where Used / Suggested Placement. Cover the most important ATS keywords from the JD analysis.`,
      };
    case "missingSkillsReport":
      return {
        system: sys + " Respond with markdown only, no preamble.",
        user: `${base}\n\nList required/preferred JD skills NOT evidenced anywhere in the resume or master profile. For each, give one honest, non-fabricating suggestion. Markdown bullet list.`,
      };
    case "atsMatchReport":
      return {
        system: "You are an ATS scoring engine. Respond with markdown only, no preamble.",
        user: `${base}\n\nWrite a short match-report explaining the resumeAnalysis scores in plain language: what's driving the score up, what's holding it back, and the single highest-leverage fix. Markdown, under 200 words.`,
      };
    case "interviewQuestions":
      return {
        system: sys + " Respond with markdown only, no preamble.",
        user: `${base}\n\nList 8-10 likely interview questions grouped under "## Technical" and "## Behavioral" headers, based on the overlap between the JD and this candidate's real, documented background.`,
      };
    case "coverLetter":
      return {
        system: sys + " Respond with markdown only, no preamble.",
        user: `${base}\n\nWrite a concise 250-300 word cover letter for this job, using only truthful information from the source material.`,
      };
    case "linkedinAbout":
      return {
        system: sys + " Respond with plain text only, no preamble, no markdown headers.",
        user: `${base}\n\nWrite a first-person LinkedIn "About" section, 150-200 words, warm but professional, truthful, lightly keyword-optimized for the target role.`,
      };
    case "resumeScore":
      return {
        system: "You are an ATS resume grader. Respond with markdown only, no preamble.",
        user: `${base}\n\nGive one overall score out of 100 as a heading (## Resume Score: NN/100), then 4-5 lines of rationale, then a "### Top 3 Fixes" list grounded only in the provided material.`,
      };
    default:
      return { system: "", user: "" };
  }
}

/* ------------------------------------ UI BITS -------------------------------- */

function IconBtn({ icon: Icon, onClick, title, t, active, size = 16, big }) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: big ? 40 : 30, height: big ? 40 : 30, borderRadius: 8,
        background: active ? t.accentSoft : "transparent",
        border: `1px solid ${active ? t.accent : "transparent"}`,
        color: active ? t.accentText : t.textDim, cursor: "pointer",
        transition: "all .15s", flexShrink: 0,
      }}
    >
      <Icon size={size} />
    </button>
  );
}

function Chip({ children, tone = "neutral", t, mono = true }) {
  const toneMap = {
    neutral: { bg: t.surface3, fg: t.textDim, bd: t.border },
    accent: { bg: t.accentSoft, fg: t.accentText, bd: t.accent },
    success: { bg: t.successSoft, fg: t.success, bd: t.success },
    warn: { bg: t.warnSoft, fg: t.warn, bd: t.warn },
    danger: { bg: t.dangerSoft, fg: t.danger, bd: t.danger },
  };
  const c = toneMap[tone];
  return (
    <span
      style={{
        display: "inline-block", padding: "3px 8px", borderRadius: 6,
        fontSize: 11.5, fontFamily: mono ? "'JetBrains Mono', monospace" : "'Inter', sans-serif",
        background: c.bg, color: c.fg, border: `1px solid ${c.bd}55`,
        marginRight: 6, marginBottom: 6, lineHeight: 1.6,
      }}
    >
      {children}
    </span>
  );
}

function ScoreRing({ label, value = 0, t, size = 68 }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value || 0));
  const offset = c - (pct / 100) * c;
  const color = pct >= 75 ? t.success : pct >= 45 ? t.warn : t.danger;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={t.surface3} strokeWidth="6" fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="6" fill="none"
          strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round"
          style={{ transition: "stroke-dashoffset .6s ease" }}
        />
        <text
          x="50%" y="50%" textAnchor="middle" dy="0.35em"
          fill={t.text} fontSize="15" fontWeight="600"
          style={{ transform: `rotate(90deg)`, transformOrigin: "center", fontFamily: "'Space Grotesk', sans-serif" }}
        >
          {Math.round(pct)}
        </text>
      </svg>
      <span style={{ fontSize: 10.5, color: t.textDim, textAlign: "center", fontFamily: "'Inter', sans-serif" }}>{label}</span>
    </div>
  );
}

function Section({ title, subtitle, defaultOpen = false, t, children, badge }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ borderBottom: `1px solid ${t.border}` }}>
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "12px 14px", background: "transparent", border: "none", cursor: "pointer",
          color: t.text, fontFamily: "'Inter', sans-serif", fontSize: 13.5, fontWeight: 500,
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {open ? <ChevronDown size={14} color={t.textFaint} /> : <ChevronRight size={14} color={t.textFaint} />}
          {title}
        </span>
        {badge}
      </button>
      {open && (
        <div style={{ padding: "0 14px 16px" }}>
          {subtitle && <p style={{ fontSize: 11.5, color: t.textFaint, marginTop: -2, marginBottom: 10, lineHeight: 1.5 }}>{subtitle}</p>}
          {children}
        </div>
      )}
    </div>
  );
}

function TArea({ value, onChange, placeholder, t, rows = 4, mono, mobile }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      style={{
        width: "100%", resize: "vertical", background: t.surface2, color: t.text,
        border: `1px solid ${t.border}`, borderRadius: 8, padding: "9px 10px",
        fontSize: mobile ? 16 : 12.5, fontFamily: mono ? "'JetBrains Mono', monospace" : "'Inter', sans-serif",
        outline: "none", lineHeight: 1.5,
      }}
      onFocus={(e) => (e.target.style.borderColor = t.accent)}
      onBlur={(e) => (e.target.style.borderColor = t.border)}
    />
  );
}

function Field({ value, onChange, placeholder, t, mobile, type = "text" }) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      style={{
        width: "100%", background: t.surface2, color: t.text,
        border: `1px solid ${t.border}`, borderRadius: 8, padding: "9px 10px",
        fontSize: mobile ? 16 : 12.5, fontFamily: "'Inter', sans-serif", outline: "none", marginBottom: 8,
      }}
      onFocus={(e) => (e.target.style.borderColor = t.accent)}
      onBlur={(e) => (e.target.style.borderColor = t.border)}
    />
  );
}

function PrimaryButton({ children, onClick, t, loading, disabled, icon: Icon = Sparkles, small, mobile }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      style={{
        display: "inline-flex", alignItems: "center", gap: 7,
        padding: mobile ? "10px 14px" : small ? "6px 10px" : "9px 16px",
        borderRadius: 8, border: "none", cursor: disabled || loading ? "default" : "pointer",
        background: disabled ? THEME_SURFACE3(t) : t.accent,
        color: disabled ? t.textFaint : t.bg,
        fontFamily: "'Inter', sans-serif", fontSize: mobile ? 13.5 : small ? 12 : 13, fontWeight: 600,
        opacity: disabled ? 0.6 : 1, transition: "opacity .15s",
      }}
    >
      {loading ? <Loader2 size={small ? 13 : 15} className="spin" /> : <Icon size={small ? 13 : 15} />}
      {children}
    </button>
  );
}
function THEME_SURFACE3(t) { return t.surface3; }

function GhostButton({ children, onClick, t, icon: Icon, small = true, mobile, loading, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      style={{
        display: "inline-flex", alignItems: "center", gap: 6,
        padding: mobile ? "9px 12px" : small ? "5px 9px" : "8px 14px", borderRadius: 7,
        border: `1px solid ${t.border}`, background: t.surface2, color: t.textDim,
        fontFamily: "'Inter', sans-serif", fontSize: mobile ? 12.5 : 11.5, fontWeight: 500,
        cursor: disabled || loading ? "default" : "pointer", opacity: disabled || loading ? 0.6 : 1,
      }}
    >
      {loading ? <Loader2 size={12.5} className="spin" /> : Icon && <Icon size={12.5} />}
      {children}
    </button>
  );
}

/** Hidden native file input triggered by a GhostButton, since styling a raw
 * <input type="file"> consistently across browsers isn't practical. */
function FileUploadButton({ t, mobile, accept, onFile, icon: Icon = Upload, loading, children }) {
  const inputRef = useRef(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      <GhostButton t={t} mobile={mobile} icon={Icon} loading={loading} onClick={() => inputRef.current?.click()}>
        {children}
      </GhostButton>
    </>
  );
}

function downloadFile(filename, content, mime = "text/plain") {
  // Primary path: blob + anchor click. This silently no-ops in some sandboxed
  // mobile webviews (no error thrown), so callers should not assume success.
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  } catch (e) {
    return false;
  }
}

/** Copies text with a fallback chain: async Clipboard API -> execCommand -> caller shows manual UI. */
function robustCopy(text) {
  return new Promise((resolve) => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => resolve(true)).catch(() => resolve(execCommandCopy(text)));
    } else {
      resolve(execCommandCopy(text));
    }
  });
}
function execCommandCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch (e) {
    return false;
  }
}

/* Simple markdown renderer (headers, bullets, bold, tables) - no external libs */
function MarkdownView({ md, t }) {
  if (!md) return null;
  const lines = md.split("\n");
  const els = [];
  let listBuf = [];
  const flushList = (key) => {
    if (listBuf.length) {
      els.push(
        <ul key={"ul" + key} style={{ margin: "4px 0 10px 18px", padding: 0 }}>
          {listBuf.map((li, i) => (
            <li key={i} style={{ marginBottom: 4, color: t.text, fontSize: 13, lineHeight: 1.55 }}
              dangerouslySetInnerHTML={{ __html: inlineMd(li) }} />
          ))}
        </ul>
      );
      listBuf = [];
    }
  };
  function inlineMd(s) {
    return s
      .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>")
      .replace(/`(.*?)`/g, `<code style="background:${t.surface3};padding:1px 5px;border-radius:4px;font-family:'JetBrains Mono',monospace;font-size:12px;">$1</code>`);
  }
  lines.forEach((line, idx) => {
    if (/^##\s+/.test(line)) {
      flushList(idx);
      els.push(
        <h3 key={idx} style={{
          fontFamily: "'Space Grotesk', sans-serif", fontSize: 14.5, fontWeight: 600,
          color: t.accentText, marginTop: 18, marginBottom: 6, paddingBottom: 5,
          borderBottom: `1px solid ${t.border}`, letterSpacing: 0.2,
        }}>{line.replace(/^##\s+/, "")}</h3>
      );
    } else if (/^#\s+/.test(line)) {
      flushList(idx);
      els.push(<h2 key={idx} style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 18, fontWeight: 700, color: t.text, marginBottom: 4 }}>{line.replace(/^#\s+/, "")}</h2>);
    } else if (/^###\s+/.test(line)) {
      flushList(idx);
      els.push(<h4 key={idx} style={{ fontFamily: "'Inter',sans-serif", fontSize: 13, fontWeight: 600, color: t.text, marginTop: 10 }}>{line.replace(/^###\s+/, "")}</h4>);
    } else if (/^-\s+/.test(line) || /^\u2022\s+/.test(line)) {
      listBuf.push(line.replace(/^[-\u2022]\s+/, ""));
    } else if (/^\|/.test(line)) {
      flushList(idx);
      const cells = line.split("|").map((c) => c.trim()).filter((c) => c.length);
      const isSep = cells.every((c) => /^:?-+:?$/.test(c));
      if (!isSep) {
        els.push(
          <div key={idx} style={{ display: "flex", gap: 8, padding: "5px 0", borderBottom: `1px solid ${t.border}`, fontSize: 12.5, flexWrap: "wrap" }}>
            {cells.map((c, i) => <div key={i} style={{ flex: 1, minWidth: 100, color: t.text }} dangerouslySetInnerHTML={{ __html: inlineMd(c) }} />)}
          </div>
        );
      }
    } else if (line.trim() === "") {
      flushList(idx);
      els.push(<div key={idx} style={{ height: 6 }} />);
    } else {
      flushList(idx);
      els.push(<p key={idx} style={{ color: t.text, fontSize: 13, lineHeight: 1.6, margin: "2px 0" }} dangerouslySetInnerHTML={{ __html: inlineMd(line) }} />);
    }
  });
  flushList("end");
  return <div style={{ fontFamily: "'Inter', sans-serif" }}>{els}</div>;
}

function highlightLatexLine(line) {
  let escaped = line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (/^\s*%/.test(line)) return `<span style="color:#6B7280">${escaped}</span>`;
  escaped = escaped.replace(/(\\[a-zA-Z]+)/g, '<span style="color:#7EA1FF">$1</span>');
  escaped = escaped.replace(/([{}])/g, '<span style="opacity:.5">$1</span>');
  escaped = escaped.replace(/(%.*)$/, '<span style="color:#6B7280">$1</span>');
  return escaped;
}

function LatexView({ code, t }) {
  if (!code) return null;
  const lines = code.split("\n");
  return (
    <pre style={{
      background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 10, padding: 16,
      overflowX: "auto", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, lineHeight: 1.7,
      color: t.text, margin: 0, whiteSpace: "pre",
    }}>
      {lines.map((line, i) => (
        <div key={i} dangerouslySetInnerHTML={{ __html: highlightLatexLine(line) || "&nbsp;" }} />
      ))}
    </pre>
  );
}

/** Guaranteed export path: auto-attempts copy/download, always shows a selectable
 * textarea as a manual fallback since Clipboard API and anchor-download are both
 * commonly blocked in sandboxed/embedded mobile webviews. */
function ExportModal({ t, isMobile, filename, content, mime, onClose }) {
  const taRef = useRef(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const el = taRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const doCopy = async () => {
    const ok = await robustCopy(content);
    if (ok) setStatus("Copied to clipboard.");
    else {
      setStatus("Auto-copy was blocked by your browser — the text is selected below, just copy it manually (long-press → Copy on mobile).");
      taRef.current?.select();
    }
  };

  const doDownload = () => {
    const ok = downloadFile(filename, content, mime);
    setStatus(ok
      ? "Download started — check your downloads/files app. If nothing appeared, select the text below and copy it instead."
      : "Download was blocked by your browser — select the text below and copy it instead.");
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex",
      alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", zIndex: 70,
    }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: isMobile ? "100%" : 640, maxHeight: isMobile ? "88vh" : "80vh", overflowY: "auto",
          background: t.surface, border: `1px solid ${t.border}`,
          borderRadius: isMobile ? "16px 16px 0 0" : 12, padding: 18,
          display: "flex", flexDirection: "column",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 14.5 }}>{filename}</div>
          <IconBtn t={t} icon={X} onClick={onClose} />
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
          <PrimaryButton t={t} small mobile={isMobile} icon={Copy} onClick={doCopy}>Copy to clipboard</PrimaryButton>
          <GhostButton t={t} mobile={isMobile} icon={FileDown} onClick={doDownload}>Download file</GhostButton>
        </div>
        {status && (
          <div style={{ fontSize: 11.5, color: t.textDim, background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 8, padding: "8px 10px", marginBottom: 10, lineHeight: 1.5 }}>
            {status}
          </div>
        )}
        <div style={{ fontSize: 11, color: t.textFaint, marginBottom: 6 }}>
          Or select the text below and copy manually — this always works, even if the buttons above are blocked by your browser:
        </div>
        <textarea
          ref={taRef}
          readOnly
          value={content}
          onFocus={(e) => e.target.select()}
          style={{
            width: "100%", flex: 1, minHeight: isMobile ? 220 : 320, resize: "vertical",
            background: t.surface2, color: t.text, border: `1px solid ${t.border}`, borderRadius: 8,
            padding: 10, fontFamily: "'JetBrains Mono', monospace", fontSize: isMobile ? 13 : 12, lineHeight: 1.5,
          }}
        />
      </div>
    </div>
  );
}

/* --------------------------------- MAIN APP ----------------------------------- */

export default function App() {
  const [themeName, setThemeName] = useLocalStorage("art_theme", "light");
  const t = THEMES[themeName];
  const isMobile = useIsMobile();

  const [resume, setResume] = useLocalStorage("art_resume", "");
  const [jd, setJd] = useLocalStorage("art_jd", "");
  const [profile, setProfile] = useLocalStorage("art_profile", EMPTY_PROFILE);
  const [latexTemplate, setLatexTemplate] = useLocalStorage("art_latexTemplate", DEFAULT_LATEX_TEMPLATE);
  const [constraints, setConstraints] = useLocalStorage("art_constraints", DEFAULT_CONSTRAINTS);

  const [jdAnalysis, setJdAnalysis] = useLocalStorage("art_jdAnalysis", null);
  const [resumeAnalysis, setResumeAnalysis] = useLocalStorage("art_resumeAnalysis", null);
  const [outputs, setOutputs] = useLocalStorage("art_outputs", {});
  const [changesByTab, setChangesByTab] = useLocalStorage("art_changesByTab", {});

  const [company, setCompany] = useLocalStorage("art_company", "");
  const [role, setRole] = useLocalStorage("art_role", "");
  const [manifest, setManifest] = useLocalStorage("art_manifest", []);

  const [userKeys, setUserKeys] = useLocalStorage("art_apiKeys", {
    kimi: "", gemini: "", groq: "", nvidia: "",
  });
  const resolvedKeys = resolveApiKeys(userKeys);
  const hasAnyKey = Object.values(resolvedKeys).some((k) => k);
  const [showSettings, setShowSettings] = useState(false);

  const [loadingAnalyze, setLoadingAnalyze] = useState(false);
  const [loadingTab, setLoadingTab] = useState(null);
  const [parsingResume, setParsingResume] = useState(false);
  const [parsingTemplate, setParsingTemplate] = useState(false);
  const [activeTab, setActiveTab] = useState("atsResume");
  const [toast, setToast] = useState("");
  const [showPromptEngine, setShowPromptEngine] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showManifest, setShowManifest] = useState(false);
  const [showManifestExport, setShowManifestExport] = useState(false);
  const [leftW, setLeftW] = useState(360);
  const [rightW, setRightW] = useState(320);
  const [mobileView, setMobileView] = useState("inputs"); // inputs | output | analysis

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 1800); };

  const compileProfile = useCallback(() => {
    const p = profile;
    let out = "";
    const personalBits = Object.entries(p.personal || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(", ");
    if (personalBits) out += `Personal: ${personalBits}\n\n`;
    PROFILE_SECTIONS.forEach((s) => {
      if (p[s.key] && p[s.key].trim()) out += `## ${s.label}\n${p[s.key].trim()}\n\n`;
    });
    return out.trim();
  }, [profile]);

  const ctx = useMemo(() => ({
    resume, profileText: compileProfile(), jd, jdAnalysis, resumeAnalysis, latexTemplate, constraints,
  }), [resume, compileProfile, jd, jdAnalysis, resumeAnalysis, latexTemplate, constraints]);

  /* ---- drag to resize (desktop only) ---- */
  const startDrag = (side) => (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startLeft = leftW, startRight = rightW;
    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (side === "left") setLeftW(Math.min(500, Math.max(280, startLeft + dx)));
      else setRightW(Math.min(440, Math.max(240, startRight - dx)));
    };
    const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
  };

  /* ---- file upload handlers ---- */
  async function handleResumeFile(file) {
    setParsingResume(true);
    try {
      const text = await extractTextFromFile(file);
      if (!text.trim()) throw new Error("no readable text found in that file");
      setResume(text);
      flash(`Loaded ${file.name}`);
    } catch (e) {
      flash(`Couldn't read ${file.name}: ${String(e?.message || e).slice(0, 100)}`);
    } finally {
      setParsingResume(false);
    }
  }

  async function handleTemplateFile(file) {
    setParsingTemplate(true);
    try {
      const text = await file.text();
      setLatexTemplate(text);
      flash(`Loaded ${file.name}`);
    } catch (e) {
      flash(`Couldn't read ${file.name}: ${String(e?.message || e).slice(0, 100)}`);
    } finally {
      setParsingTemplate(false);
    }
  }

  /* ---- generation actions ---- */
  async function runAnalyze() {
    if (!resume.trim()) { flash("Add your resume first - upload or paste it above"); return; }
    if (!jd.trim()) { flash("Paste a job description first"); return; }
    if (!hasAnyKey) { flash("Add a free API key in Settings first"); setShowSettings(true); return; }
    setLoadingAnalyze(true);
    try {
      const jdSys = "You are an expert ATS recruiter and technical sourcer. Extract structured information from job descriptions. Respond ONLY with valid JSON, no preamble, no markdown fences.";
      const jdUser = `Job Description:\n${jd}\n\nReturn JSON with exactly these keys: company (string, the hiring company's name - empty string if not stated), role (string, the job title being hired for), requiredSkills (array), preferredSkills (array), responsibilities (array, max 8), keywords (array, max 20 ATS keywords), softSkills (array), tools (array), frameworks (array), programmingLanguages (array), yearsExperience (string), niceToHave (array). Keep arrays concise, short phrases only.`;
      const { text: jdText } = await callModel(jdSys, jdUser, resolvedKeys);
      const jdParsed = parseJSONLoose(jdText) || {};
      setJdAnalysis(jdParsed);
      if (jdParsed.company && !company.trim()) setCompany(jdParsed.company);
      if (jdParsed.role && !role.trim()) setRole(jdParsed.role);

      const raSys = "You are an expert ATS scanner and resume auditor. Compare a resume against job requirements with complete honesty. Respond ONLY with valid JSON, no preamble, no markdown fences.";
      const raUser = `RESUME:\n${resume}\n\nMASTER PROFILE:\n${compileProfile()}\n\nJD ANALYSIS:\n${JSON.stringify(jdParsed)}\n\nReturn JSON with exactly these keys: atsScore (0-100 number), keywordMatchPct (0-100 number), experienceMatch (0-100 number), skillMatch (0-100 number), responsibilitiesMatch (0-100 number), missingKeywords (array, max 12), strongBullets (array of up to 5 short strings quoted/paraphrased from the resume), weakBullets (array of up to 5 objects {"original":"...", "issue":"..."}).`;
      const { text: raText } = await callModel(raSys, raUser, resolvedKeys);
      const raParsed = parseJSONLoose(raText) || {};
      setResumeAnalysis(raParsed);
      flash("Analysis complete");
      if (isMobile) setMobileView("analysis");
    } catch (e) {
      flash(`Analysis failed: ${String(e?.message || e).slice(0, 140)}`);
    } finally {
      setLoadingAnalyze(false);
    }
  }

  /** Only resume/cover-letter outputs get versioned filenames + a manifest entry -
   * those are the actual application artifacts; regenerating exploratory reports
   * (keyword report, interview prep, etc.) shouldn't rack up manifest clutter. */
  function recordManifestEntry(outputId, provider) {
    const tab = OUTPUT_TABS.find((o) => o.id === outputId);
    const ext = tab?.kind === "latex" ? "tex" : "md";
    const { filename, version } = buildVersionedFilename(company, role, outputId, ext, manifest);
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      company, role,
      jdHash: hashText(jd),
      outputId,
      filename,
      version,
      model: provider || "",
      fitScore: resumeAnalysis?.atsScore ?? null,
      appliedDate: "",
      response: "",
      outcome: "",
    };
    setManifest((m) => [...m, entry]);
  }

  const updateManifestEntry = (id, patch) =>
    setManifest((m) => m.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  async function generateTab(id) {
    if (!resume.trim()) { flash("Add your resume first - upload or paste it above"); return; }
    if (!hasAnyKey) { flash("Add a free API key in Settings first"); setShowSettings(true); return; }
    setLoadingTab(id);
    try {
      const { system, user } = buildPrompts(id, ctx);
      const { text, provider } = await callModel(system, user, resolvedKeys);
      const tab = OUTPUT_TABS.find((o) => o.id === id);
      if (tab?.kind === "latex") {
        const { latex, changes } = parseLatexResponse(text);
        setOutputs((o) => ({ ...o, [id]: latex }));
        setChangesByTab((c) => ({ ...c, [id]: changes }));
      } else {
        setOutputs((o) => ({ ...o, [id]: text }));
      }
      if (id === "atsResume" || id === "coverLetter") recordManifestEntry(id, provider);
    } catch (e) {
      flash(`Generation failed: ${String(e?.message || e).slice(0, 140)}`);
    } finally {
      setLoadingTab(null);
    }
  }

  async function generateAll() {
    if (!resume.trim()) { flash("Add your resume first - upload or paste it above"); return; }
    if (!hasAnyKey) { flash("Add a free API key in Settings first"); setShowSettings(true); return; }
    for (const tab of OUTPUT_TABS) {
      // eslint-disable-next-line no-await-in-loop
      await generateTab(tab.id);
    }
    flash("All outputs generated");
  }

  const copyActive = async () => {
    const content = outputs[activeTab] || "";
    if (!content) return;
    const ok = await robustCopy(content);
    if (ok) flash("Copied to clipboard");
    else setShowExport(true); // clipboard blocked - fall back to manual copy view
  };

  const updateProfileField = (key, val) => setProfile((p) => ({ ...p, [key]: val }));
  const updatePersonal = (key, val) => setProfile((p) => ({ ...p, personal: { ...p.personal, [key]: val } }));

  const activeMeta = OUTPUT_TABS.find((o) => o.id === activeTab);
  const activeContent = outputs[activeTab] || "";
  const activeChanges = changesByTab[activeTab] || [];
  const activeManifestEntry = [...manifest].reverse().find((e) => e.outputId === activeTab);
  const activeFilename =
    activeManifestEntry?.filename || `${activeTab}.${activeMeta?.kind === "latex" ? "tex" : "md"}`;

  /* ------------------------------ SHARED PANELS ------------------------------ */

  const InputsPanel = (
    <div className={themeName === "light" ? "paper-grain" : undefined} style={{ width: isMobile ? "100%" : leftW, minWidth: isMobile ? "auto" : leftW, borderRight: isMobile ? "none" : `1px solid ${t.border}`, background: t.surface, overflowY: "auto", height: "100%" }}>
      <Section title="1 · Resume Content" defaultOpen t={t}
        subtitle="Upload your resume (PDF, DOCX, or text) or paste it below. Used for analysis and as a truthful content source - never invented from nothing."
        badge={<Chip t={t} tone="neutral">{resume.length} chars</Chip>}>
        <div style={{ marginBottom: 8 }}>
          <FileUploadButton t={t} mobile={isMobile} accept=".pdf,.docx,.txt,.md" loading={parsingResume} onFile={handleResumeFile}>
            Upload resume (PDF/DOCX/TXT)
          </FileUploadButton>
        </div>
        <TArea t={t} mobile={isMobile} value={resume} onChange={setResume} rows={10} placeholder="...or paste your resume here (plain text or markdown)" />
      </Section>

      <Section title="2 · LaTeX Template" t={t}
        subtitle="A clean, ATS-friendly template is used by default. Upload or paste your own .tex source to keep your exact design instead — only the words inside it change."
        badge={<Chip t={t} tone={latexTemplate === DEFAULT_LATEX_TEMPLATE ? "neutral" : latexTemplate ? "accent" : "neutral"}>{latexTemplate === DEFAULT_LATEX_TEMPLATE ? "default template" : latexTemplate ? "custom" : "none"}</Chip>}>
        <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
          <FileUploadButton t={t} mobile={isMobile} accept=".tex" loading={parsingTemplate} onFile={handleTemplateFile}>
            Upload .tex file
          </FileUploadButton>
          <GhostButton t={t} mobile={isMobile} onClick={() => setLatexTemplate(DEFAULT_LATEX_TEMPLATE)}>Reset to default template</GhostButton>
        </div>
        <TArea t={t} mono mobile={isMobile} rows={10} value={latexTemplate} onChange={setLatexTemplate} placeholder={"\\documentclass{article}\n...paste your .tex resume here..."} />
      </Section>

      <Section title="3 · Job Description" defaultOpen t={t}
        subtitle="The role you're tailoring for."
        badge={<Chip t={t} tone="neutral">{jd.length} chars</Chip>}>
        <TArea t={t} mobile={isMobile} value={jd} onChange={setJd} rows={8} placeholder="Paste the target job description..." />
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11, color: t.textDim, marginBottom: 4, fontWeight: 500 }}>Company</div>
            <Field t={t} mobile={isMobile} value={company} onChange={setCompany} placeholder="Auto-filled by Analyze" />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11, color: t.textDim, marginBottom: 4, fontWeight: 500 }}>Role / Job Title</div>
            <Field t={t} mobile={isMobile} value={role} onChange={setRole} placeholder="Auto-filled by Analyze" />
          </div>
        </div>
        <div style={{ fontSize: 11, color: t.textFaint, marginTop: -4, marginBottom: 10, lineHeight: 1.5 }}>
          Used to name and version generated resumes/cover letters (company-role-date-vN) — edit if
          the auto-extracted values are wrong or the JD doesn't state them.
        </div>
        <div>
          <PrimaryButton t={t} mobile={isMobile} onClick={runAnalyze} loading={loadingAnalyze} icon={BarChart3}>
            Analyze JD &amp; Resume
          </PrimaryButton>
        </div>
      </Section>

      <Section title="4 · Master Career Profile" t={t}
        subtitle="Extra truthful facts that are NOT already in your resume — older projects, metrics, STAR stories, certifications. Fill it in once; the generator pulls from resume + this profile so it has more real material to draw on. It still never invents anything that isn't written here."
        badge={<Chip t={t} tone="neutral">optional, reused every time</Chip>}>
        <div style={{ marginBottom: 10 }}>
          <Field t={t} mobile={isMobile} value={profile.personal.name} onChange={(v) => updatePersonal("name", v)} placeholder="Full name" />
          <Field t={t} mobile={isMobile} value={profile.personal.email} onChange={(v) => updatePersonal("email", v)} placeholder="Email" />
          <Field t={t} mobile={isMobile} value={profile.personal.phone} onChange={(v) => updatePersonal("phone", v)} placeholder="Phone" />
          <Field t={t} mobile={isMobile} value={profile.personal.linkedin} onChange={(v) => updatePersonal("linkedin", v)} placeholder="LinkedIn URL" />
          <Field t={t} mobile={isMobile} value={profile.personal.github} onChange={(v) => updatePersonal("github", v)} placeholder="GitHub URL" />
          <Field t={t} mobile={isMobile} value={profile.personal.portfolio} onChange={(v) => updatePersonal("portfolio", v)} placeholder="Portfolio URL" />
        </div>
        {PROFILE_SECTIONS.map((s) => (
          <div key={s.key} style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 11, color: t.textDim, marginBottom: 4, fontWeight: 500 }}>{s.label}</div>
            <TArea t={t} mobile={isMobile} rows={2} value={profile[s.key]} onChange={(v) => updateProfileField(s.key, v)} placeholder={`Add ${s.label.toLowerCase()}...`} />
          </div>
        ))}
      </Section>

      <Section title="5 · Constraints & Rules" t={t}
        subtitle="Hard rules the model must follow before generating anything — like a CLAUDE.md for your resume. Edit freely; every generation call includes this verbatim."
        badge={<ListChecks size={14} color={t.textFaint} />}>
        <TArea t={t} mono mobile={isMobile} rows={10} value={constraints} onChange={setConstraints} placeholder="One rule per line..." />
        <div style={{ marginTop: 8 }}>
          <GhostButton t={t} mobile={isMobile} onClick={() => setConstraints(DEFAULT_CONSTRAINTS)}>Reset to defaults</GhostButton>
        </div>
      </Section>
    </div>
  );

  const OutputPanel = (
    <div className={themeName === "light" ? "paper-grain" : undefined} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: t.bg, height: "100%" }}>
      <div style={{ display: "flex", overflowX: "auto", borderBottom: `1px solid ${t.border}`, background: t.surface, padding: "0 8px" }}>
        {OUTPUT_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: "flex", alignItems: "center", gap: 6, padding: isMobile ? "12px 12px" : "10px 12px",
                background: "transparent", border: "none", cursor: "pointer", whiteSpace: "nowrap",
                color: isActive ? t.accentText : t.textDim,
                borderBottom: `2px solid ${isActive ? t.accent : "transparent"}`,
                fontSize: isMobile ? 13 : 12.5, fontWeight: 500, fontFamily: "'Inter', sans-serif",
              }}
            >
              <Icon size={13} /> {tab.label}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 14px", borderBottom: `1px solid ${t.border}`, flexWrap: "wrap", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <PrimaryButton t={t} small mobile={isMobile} onClick={() => generateTab(activeTab)} loading={loadingTab === activeTab} icon={activeContent ? RefreshCw : Wand2}>
            {activeContent ? "Regenerate" : "Generate"}
          </PrimaryButton>
          <GhostButton t={t} mobile={isMobile} onClick={generateAll} icon={Sparkles}>Generate All</GhostButton>
        </div>
        {activeContent && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <GhostButton t={t} mobile={isMobile} icon={Copy} onClick={copyActive}>Copy</GhostButton>
            <GhostButton t={t} mobile={isMobile} icon={FileDown} onClick={() => setShowExport(true)}>
              {activeMeta.kind === "latex" ? "Export .tex" : "Export .md"}
            </GhostButton>
          </div>
        )}
      </div>

      {activeMeta.kind === "latex" && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", background: t.accentSoft, borderBottom: `1px solid ${t.border}`, fontSize: 11.5, color: t.accentText }}>
          <Code2 size={13} /> Raw LaTeX output — compile with pdflatex or paste into Overleaf. Nothing is rendered to PDF in-browser.
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? "14px 14px" : "18px 22px" }}>
        {loadingTab === activeTab && !activeContent && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: t.textDim, fontSize: 13 }}>
            <Loader2 size={15} className="spin" /> Generating {activeMeta.label.toLowerCase()}...
          </div>
        )}
        {!activeContent && loadingTab !== activeTab && !resume.trim() && (
          <div style={{
            display: "flex", alignItems: "flex-start", gap: 10, maxWidth: 460, marginBottom: 16,
            padding: 12, borderRadius: 10, background: t.warnSoft, border: `1px solid ${t.warn}55`,
          }}>
            <FileText size={16} color={t.warn} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ fontSize: 12.5, color: t.text, lineHeight: 1.6 }}>
              Add your resume first — upload a PDF/DOCX/text file or paste it in section 1.
              {isMobile && (
                <div style={{ marginTop: 8 }}>
                  <GhostButton t={t} mobile={isMobile} icon={FileText} onClick={() => setMobileView("inputs")}>Go to Resume Content</GhostButton>
                </div>
              )}
            </div>
          </div>
        )}
        {!activeContent && loadingTab !== activeTab && resume.trim() && !hasAnyKey && (
          <div style={{
            display: "flex", alignItems: "flex-start", gap: 10, maxWidth: 460, marginBottom: 16,
            padding: 12, borderRadius: 10, background: t.warnSoft, border: `1px solid ${t.warn}55`,
          }}>
            <Key size={16} color={t.warn} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ fontSize: 12.5, color: t.text, lineHeight: 1.6 }}>
              This is a bring-your-own-key demo — add a free API key to generate real output.
              <div style={{ marginTop: 8 }}>
                <GhostButton t={t} mobile={isMobile} icon={Key} onClick={() => setShowSettings(true)}>Add API Key</GhostButton>
              </div>
            </div>
          </div>
        )}
        {!activeContent && loadingTab !== activeTab && (
          <div style={{ color: t.textFaint, fontSize: 13, maxWidth: 460 }}>
            Nothing generated yet. Tap <b style={{ color: t.textDim }}>Generate</b> above — this pulls from your
            resume, LaTeX template, master profile, and constraints, and never invents experience.
            {!jdAnalysis && <div style={{ marginTop: 10, color: t.warn }}>Tip: run "Analyze JD &amp; Resume" first for stronger, more targeted results.</div>}
          </div>
        )}
        {activeContent && activeMeta.kind === "latex" && <LatexView code={activeContent} t={t} />}
        {activeContent && activeMeta.kind === "md" && <MarkdownView md={activeContent} t={t} />}

        {activeMeta.kind === "latex" && activeChanges.length > 0 && (
          <div style={{ marginTop: 28 }}>
            <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 13.5, marginBottom: 10, color: t.text, display: "flex", alignItems: "center", gap: 6 }}>
              <GitBranch size={14} /> Explanation of changes
            </div>
            {activeChanges.map((c, i) => (
              <div key={i} style={{ border: `1px solid ${t.border}`, borderRadius: 10, padding: 12, marginBottom: 10, background: t.surface }}>
                <div style={{ fontSize: 11.5, fontFamily: "'JetBrains Mono', monospace", color: t.danger, background: t.dangerSoft, padding: "5px 8px", borderRadius: 6, marginBottom: 5, textDecoration: "line-through", opacity: 0.85 }}>
                  {c.original}
                </div>
                <div style={{ fontSize: 11.5, fontFamily: "'JetBrains Mono', monospace", color: t.success, background: t.successSoft, padding: "5px 8px", borderRadius: 6, marginBottom: 7 }}>
                  {c.new}
                </div>
                <div style={{ fontSize: 12, color: t.textDim, marginBottom: 4 }}>{c.reason}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {c.keywordAdded && <Chip t={t} tone="accent">+ {c.keywordAdded}</Chip>}
                  {c.atsBenefit && <Chip t={t} tone="neutral" mono={false}>{c.atsBenefit}</Chip>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const AnalysisPanel = (
    <div className={themeName === "light" ? "paper-grain" : undefined} style={{ width: isMobile ? "100%" : rightW, minWidth: isMobile ? "auto" : rightW, borderLeft: isMobile ? "none" : `1px solid ${t.border}`, background: t.surface, overflowY: "auto", padding: 16, height: "100%" }}>
      <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 13.5, marginBottom: 12 }}>Analysis</div>

      {!resumeAnalysis && (
        <div style={{ fontSize: 12, color: t.textFaint, lineHeight: 1.5 }}>
          Run "Analyze JD &amp; Resume" to see match scores, keyword gaps, and bullet-quality feedback here.
        </div>
      )}

      {resumeAnalysis && (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", marginBottom: 16 }}>
            <ScoreRing t={t} label="ATS Score" value={resumeAnalysis.atsScore} />
            <ScoreRing t={t} label="Keyword Match" value={resumeAnalysis.keywordMatchPct} />
            <ScoreRing t={t} label="Experience" value={resumeAnalysis.experienceMatch} />
            <ScoreRing t={t} label="Skills" value={resumeAnalysis.skillMatch} />
            <ScoreRing t={t} label="Responsibilities" value={resumeAnalysis.responsibilitiesMatch} />
          </div>

          {resumeAnalysis.missingKeywords?.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: t.textDim, marginBottom: 6 }}>MISSING KEYWORDS</div>
              <div>{resumeAnalysis.missingKeywords.map((k, i) => <Chip key={i} t={t} tone="warn">{k}</Chip>)}</div>
            </div>
          )}

          {resumeAnalysis.strongBullets?.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: t.textDim, marginBottom: 6 }}>STRONG BULLETS</div>
              {resumeAnalysis.strongBullets.map((b, i) => (
                <div key={i} style={{ fontSize: 11.5, color: t.success, background: t.successSoft, borderRadius: 6, padding: "6px 8px", marginBottom: 5 }}>{b}</div>
              ))}
            </div>
          )}

          {resumeAnalysis.weakBullets?.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: t.textDim, marginBottom: 6 }}>WEAK BULLETS</div>
              {resumeAnalysis.weakBullets.map((b, i) => (
                <div key={i} style={{ marginBottom: 7 }}>
                  <div style={{ fontSize: 11.5, color: t.danger, background: t.dangerSoft, borderRadius: 6, padding: "6px 8px" }}>{b.original}</div>
                  <div style={{ fontSize: 11, color: t.textFaint, marginTop: 3 }}>{b.issue}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {jdAnalysis && (
        <div style={{ marginTop: 8, borderTop: `1px solid ${t.border}`, paddingTop: 14 }}>
          <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 13.5, marginBottom: 10 }}>JD Breakdown</div>
          {[
            ["Required Skills", jdAnalysis.requiredSkills, "accent"],
            ["Preferred Skills", jdAnalysis.preferredSkills, "neutral"],
            ["Tools", jdAnalysis.tools, "neutral"],
            ["Frameworks", jdAnalysis.frameworks, "neutral"],
            ["Languages", jdAnalysis.programmingLanguages, "neutral"],
            ["Soft Skills", jdAnalysis.softSkills, "neutral"],
            ["Nice to Have", jdAnalysis.niceToHave, "neutral"],
          ].map(([label, arr, tone]) => arr?.length ? (
            <div key={label} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: t.textFaint, marginBottom: 5 }}>{label.toUpperCase()}</div>
              <div>{arr.map((k, i) => <Chip key={i} t={t} tone={tone}>{k}</Chip>)}</div>
            </div>
          ) : null)}
          {jdAnalysis.yearsExperience && (
            <div style={{ fontSize: 12, color: t.textDim, marginBottom: 6 }}>Experience required: <b style={{ color: t.text }}>{jdAnalysis.yearsExperience}</b></div>
          )}
          {jdAnalysis.responsibilities?.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: t.textFaint, marginBottom: 5 }}>RESPONSIBILITIES</div>
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {jdAnalysis.responsibilities.map((r, i) => <li key={i} style={{ fontSize: 11.5, color: t.textDim, marginBottom: 4 }}>{r}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );

  /* ------------------------------------ RENDER ------------------------------------ */

  return (
    <div style={{
      height: "100vh", width: "100%", background: t.bg, color: t.text,
      display: "flex", flexDirection: "column", overflow: "hidden",
      fontFamily: "'Inter', sans-serif",
    }}>
      <style>{`
        ${FONT_IMPORT}
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        ::-webkit-scrollbar { width: 8px; height: 8px; }
        ::-webkit-scrollbar-thumb { background: ${t.borderLight}; border-radius: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        .spin { animation: spin 0.9s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        textarea, input { font-family: 'Inter', sans-serif; }
        button { -webkit-appearance: none; }
        /* Paper-grain texture for the light/paper theme's surfaces - soft mottled cloud-like
           grain (low baseFrequency = larger blotches, not TV-static) plus a couple of faint
           vertical crease lines, matching the uploaded reference photo's aged-paper look.
           Applied per-panel (not just the root) because each panel paints its own opaque
           background over the root - a root-level overlay would be invisible, hidden behind
           every panel painted on top of it. Confirmed this was happening (computed opacity/
           blend-mode were correct but nothing rendered) before switching from fixed+root to
           absolute+per-panel. */
        .paper-grain { position: relative; }
        .paper-grain::before {
          content: "";
          position: absolute;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          opacity: 0.16;
          mix-blend-mode: multiply;
          background-image:
            repeating-linear-gradient(90deg, transparent 0px, transparent 260px, rgba(17,17,17,0.05) 261px, transparent 263px, transparent 620px, rgba(17,17,17,0.04) 621px, transparent 623px),
            url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.025' numOctaves='4' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>");
        }
        .paper-grain > * { position: relative; z-index: 1; }
      `}</style>

      {/* HEADER */}
      <div className={themeName === "light" ? "paper-grain" : undefined} style={{
        height: 52, minHeight: 52, display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "0 14px", borderBottom: `1px solid ${t.border}`, background: t.surface,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
          <div style={{
            width: 28, height: 28, borderRadius: 7, background: t.accent, flexShrink: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <Target size={16} color={t.bg} />
          </div>
          <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700, fontSize: isMobile ? 14 : 15.5, letterSpacing: 0.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            ATS Resume Tailor
          </span>
          {!isMobile && (
            <button
              onClick={() => setShowSettings(true)}
              style={{
                display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer",
                fontFamily: "'JetBrains Mono', monospace", fontSize: 10.5,
                color: hasAnyKey ? t.success : t.warn,
                background: hasAnyKey ? t.successSoft : t.warnSoft,
                border: `1px solid ${hasAnyKey ? t.success : t.warn}55`,
                borderRadius: 5, padding: "2px 8px", marginLeft: 4,
              }}
            >
              <Key size={10} /> {hasAnyKey ? "API key set" : "Add API key"}
            </button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <IconBtn t={t} icon={Key} onClick={() => setShowSettings(true)} title="API Key Settings" active={!hasAnyKey} />
          <IconBtn t={t} icon={History} onClick={() => setShowManifest(true)} title="Application Manifest" />
          <IconBtn t={t} icon={Terminal} onClick={() => setShowPromptEngine(true)} title="Prompt Engine" />
          <IconBtn t={t} icon={themeName === "dark" ? Sun : Moon} onClick={() => setThemeName(themeName === "dark" ? "light" : "dark")} title="Toggle theme" />
        </div>
      </div>

      {/* BODY */}
      {!isMobile && (
        <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
          {InputsPanel}
          <div onMouseDown={startDrag("left")} style={{ width: 5, cursor: "col-resize", background: "transparent" }} />
          {OutputPanel}
          <div onMouseDown={startDrag("right")} style={{ width: 5, cursor: "col-resize", background: "transparent" }} />
          {AnalysisPanel}
        </div>
      )}

      {isMobile && (
        <>
          <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
            {mobileView === "inputs" && InputsPanel}
            {mobileView === "output" && OutputPanel}
            {mobileView === "analysis" && AnalysisPanel}
          </div>
          <div style={{
            display: "flex", borderTop: `1px solid ${t.border}`, background: t.surface,
            paddingBottom: "env(safe-area-inset-bottom, 0px)", flexShrink: 0,
          }}>
            {[
              { id: "inputs", label: "Inputs", icon: Sliders },
              { id: "output", label: "Resume", icon: FileText },
              { id: "analysis", label: "Analysis", icon: BarChart3 },
            ].map((v) => {
              const Icon = v.icon;
              const active = mobileView === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => setMobileView(v.id)}
                  style={{
                    flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
                    padding: "9px 0 8px", background: "transparent", border: "none", cursor: "pointer",
                    color: active ? t.accentText : t.textFaint,
                  }}
                >
                  <Icon size={19} />
                  <span style={{ fontSize: 10.5, fontWeight: 500, fontFamily: "'Inter', sans-serif" }}>{v.label}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* TOAST */}
      {toast && (
        <div style={{
          position: "fixed", bottom: isMobile ? 74 : 20, left: "50%", transform: "translateX(-50%)",
          background: t.surface3, color: t.text, padding: "8px 16px", borderRadius: 8,
          border: `1px solid ${t.border}`, fontSize: 12.5, display: "flex", alignItems: "center", gap: 6,
          boxShadow: "0 8px 24px rgba(0,0,0,0.35)", zIndex: 50, maxWidth: "90vw", textAlign: "center",
        }}>
          <Check size={14} color={t.success} /> {toast}
        </div>
      )}

      {/* PROMPT ENGINE MODAL */}
      {showPromptEngine && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex",
          alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", zIndex: 60,
        }} onClick={() => setShowPromptEngine(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: isMobile ? "100%" : 640, maxHeight: isMobile ? "85vh" : "78vh", overflowY: "auto",
              background: t.surface, border: `1px solid ${t.border}`,
              borderRadius: isMobile ? "16px 16px 0 0" : 12, padding: 20,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 15 }}>
                <Terminal size={16} /> Prompt Engine
              </div>
              <IconBtn t={t} icon={X} onClick={() => setShowPromptEngine(false)} />
            </div>
            <p style={{ fontSize: 12, color: t.textDim, marginBottom: 12, lineHeight: 1.5 }}>
              Every generation call is built from this base rule plus your live Constraints &amp; Rules section (§5),
              resume, LaTeX template, master profile, JD, and JD/resume analysis. Nothing is sent anywhere except
              whichever model provider (Kimi, Gemini, Groq, or NVIDIA NIM) answers the call when you tap Generate.
            </p>
            <pre style={{
              background: t.surface2, border: `1px solid ${t.border}`, borderRadius: 8, padding: 12,
              fontSize: 11.5, fontFamily: "'JetBrains Mono', monospace", color: t.textDim, whiteSpace: "pre-wrap", lineHeight: 1.6,
            }}>{buildSystemBase(constraints)}</pre>
            <div style={{ fontSize: 11, color: t.textFaint, marginTop: 12, display: "flex", gap: 6 }}>
              <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>Edit your rules in section 5 of Inputs — this preview updates live.</span>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS MODAL - bring-your-own-key, the only way this public deploy generates output */}
      {showSettings && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex",
          alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", zIndex: 60,
        }} onClick={() => setShowSettings(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: isMobile ? "100%" : 560, maxHeight: isMobile ? "85vh" : "80vh", overflowY: "auto",
              background: t.surface, border: `1px solid ${t.border}`,
              borderRadius: isMobile ? "16px 16px 0 0" : 12, padding: 20,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 15 }}>
                <Key size={16} /> API Key Settings
              </div>
              <IconBtn t={t} icon={X} onClick={() => setShowSettings(false)} />
            </div>
            <p style={{ fontSize: 12, color: t.textDim, marginBottom: 16, lineHeight: 1.6 }}>
              This is a bring-your-own-key demo — no AI provider keys are bundled with this site.
              Paste your own key for at least one provider below to generate real output. Keys
              are stored only in <b style={{ color: t.text }}>your browser's localStorage</b> and
              sent directly to that provider's API — never to any server this site controls.
            </p>
            {PROVIDER_KEY_INFO.map((p) => (
              <div key={p.keyName} style={{ marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4, flexWrap: "wrap", gap: 4 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: t.text }}>{p.label}</div>
                  <a
                    href={p.url} target="_blank" rel="noopener noreferrer"
                    style={{ fontSize: 11, color: t.accentText, display: "inline-flex", alignItems: "center", gap: 3, textDecoration: "none" }}
                  >
                    Get a free key <ExternalLink size={11} />
                  </a>
                </div>
                <Field
                  t={t} mobile={isMobile} type="password"
                  value={userKeys[p.keyName]}
                  onChange={(v) => setUserKeys((k) => ({ ...k, [p.keyName]: v }))}
                  placeholder="Paste your key here"
                />
                {p.note && <div style={{ fontSize: 10.5, color: t.textFaint, marginTop: 2 }}>{p.note}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MANIFEST MODAL - versioned resume/cover-letter history + outcome tracking */}
      {showManifest && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex",
          alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", zIndex: 60,
        }} onClick={() => setShowManifest(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: isMobile ? "100%" : 760, maxHeight: isMobile ? "85vh" : "80vh", overflowY: "auto",
              background: t.surface, border: `1px solid ${t.border}`,
              borderRadius: isMobile ? "16px 16px 0 0" : 12, padding: 20,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: "'Space Grotesk', sans-serif", fontWeight: 600, fontSize: 15 }}>
                <History size={16} /> Application Manifest
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {manifest.length > 0 && (
                  <GhostButton t={t} mobile={isMobile} icon={FileDown} onClick={() => setShowManifestExport(true)}>Export JSON</GhostButton>
                )}
                <IconBtn t={t} icon={X} onClick={() => setShowManifest(false)} />
              </div>
            </div>
            <p style={{ fontSize: 12, color: t.textDim, marginBottom: 14, lineHeight: 1.5 }}>
              One entry per generated ATS Resume or Cover Letter, auto-named company-role-date-vN.
              Applied date, response, and outcome are yours to fill in after the fact — nothing here
              is tracked automatically.
            </p>
            {manifest.length === 0 && (
              <div style={{ fontSize: 12.5, color: t.textFaint }}>
                Nothing yet — generate an ATS Resume or Cover Letter and it'll show up here.
              </div>
            )}
            {[...manifest].reverse().map((e) => (
              <div key={e.id} style={{ border: `1px solid ${t.border}`, borderRadius: 10, padding: 12, marginBottom: 10, background: t.surface2 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                  <div>
                    <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: t.text, fontWeight: 600 }}>{e.filename}</div>
                    <div style={{ fontSize: 11, color: t.textFaint, marginTop: 2 }}>
                      {new Date(e.timestamp).toLocaleString()} · {OUTPUT_TABS.find((o) => o.id === e.outputId)?.label || e.outputId}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {e.model && <Chip t={t} tone="accent">{e.model}</Chip>}
                    {e.fitScore != null && (
                      <Chip t={t} tone={e.fitScore >= 75 ? "success" : e.fitScore >= 45 ? "warn" : "danger"}>{Math.round(e.fitScore)} fit</Chip>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: t.textDim, marginBottom: 8 }}>
                  {e.company || "(no company)"} · {e.role || "(no role)"}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 130 }}>
                    <div style={{ fontSize: 10.5, color: t.textFaint, marginBottom: 3 }}>Applied</div>
                    <input
                      type="date"
                      value={e.appliedDate || ""}
                      onChange={(ev) => updateManifestEntry(e.id, { appliedDate: ev.target.value })}
                      style={{
                        width: "100%", background: t.surface, color: t.text, border: `1px solid ${t.border}`,
                        borderRadius: 6, padding: "5px 7px", fontSize: 12, fontFamily: "'Inter', sans-serif",
                      }}
                    />
                  </div>
                  <div style={{ minWidth: 130 }}>
                    <div style={{ fontSize: 10.5, color: t.textFaint, marginBottom: 3 }}>Response</div>
                    <select
                      value={e.response || ""}
                      onChange={(ev) => updateManifestEntry(e.id, { response: ev.target.value })}
                      style={{
                        width: "100%", background: t.surface, color: t.text, border: `1px solid ${t.border}`,
                        borderRadius: 6, padding: "5px 7px", fontSize: 12, fontFamily: "'Inter', sans-serif",
                      }}
                    >
                      <option value="">—</option>
                      <option value="No response">No response</option>
                      <option value="Rejected">Rejected</option>
                      <option value="Interview">Interview</option>
                      <option value="Offer">Offer</option>
                      <option value="Withdrawn">Withdrawn</option>
                    </select>
                  </div>
                  <div style={{ flex: 1, minWidth: 160 }}>
                    <div style={{ fontSize: 10.5, color: t.textFaint, marginBottom: 3 }}>Outcome / notes</div>
                    <input
                      value={e.outcome || ""}
                      onChange={(ev) => updateManifestEntry(e.id, { outcome: ev.target.value })}
                      placeholder="Optional notes"
                      style={{
                        width: "100%", background: t.surface, color: t.text, border: `1px solid ${t.border}`,
                        borderRadius: 6, padding: "5px 7px", fontSize: 12, fontFamily: "'Inter', sans-serif",
                      }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showManifestExport && (
        <ExportModal
          t={t}
          isMobile={isMobile}
          filename="manifest.json"
          content={JSON.stringify(manifest, null, 2)}
          mime="application/json"
          onClose={() => setShowManifestExport(false)}
        />
      )}

      {/* EXPORT MODAL - guaranteed copy/download fallback */}
      {showExport && activeContent && (
        <ExportModal
          t={t}
          isMobile={isMobile}
          filename={activeFilename}
          content={activeContent}
          mime={activeMeta.kind === "latex" ? "text/plain" : "text/markdown"}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  );
}

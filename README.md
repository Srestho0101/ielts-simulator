# Deployment Guide — IELTS Mock Test Simulator

## GitHub Pages (Static, No Backend)

### 1. Repository Setup

```bash
git init ielts-simulator
cd ielts-simulator
# Copy all project files here
git add .
git commit -m "Initial IELTS Simulator"
git remote add origin https://github.com/YOUR_USERNAME/ielts-simulator.git
git push -u origin main
```

### 2. Enable GitHub Pages

Settings → Pages → Source: **Deploy from a branch** → Branch: `main` → Folder: `/ (root)` → Save.

Your simulator will be live at: `https://YOUR_USERNAME.github.io/ielts-simulator/`

---

## Hosting Your Test Banks

The app fetches JSON test banks from any CORS-accessible URL. GitHub raw content works perfectly.

### Option A: Same Repository

```
/
├── index.html
├── css/
├── js/
└── data/
    ├── schema.json
    ├── sample-test.json
    ├── test-002.json       ← add more here
    └── test-003.json
```

Raw URL format:
```
https://raw.githubusercontent.com/YOUR_USERNAME/ielts-simulator/main/data/test-002.json
```

### Option B: Separate Private Repository

Keep question banks in a separate repo and make the repo public (or use GitHub raw with a personal access token — but tokens should NOT be in client-side code).

### Option C: Any Public CDN / Pastebin
- jsDelivr, Cloudflare R2 public bucket, etc.
- The URL must respond with `Access-Control-Allow-Origin: *` headers.

---

## Generating Tests with LLMs

### Master Prompt Template

Copy this prompt to ChatGPT, Claude, Gemini, or any LLM:

---

```
You are a professional IELTS test writer. Generate a complete IELTS Academic mock test as a JSON object.

STRICT REQUIREMENTS:
1. The JSON must be valid and parseable — no comments, no trailing commas.
2. Follow this exact top-level structure:
   { "meta": {...}, "modules": { "listening": {...}, "reading": {...}, "writing": {...} } }
3. Meta fields: id (string), title (string), version ("1.0"), created (ISO date string).
4. Listening: 2 sections, each with sectionId, title, audioUrl (use a real MP3 URL), and 5+ questions.
5. Reading: 2 passages with passageId, title, subtitle, body (use \n\n for paragraph breaks, label each paragraph A, B, C...), and 5+ questions per passage.
6. Writing: 2 tasks — Task 1 (150+ words min, graph/chart prompt), Task 2 (250+ words min, essay prompt).
7. Question types allowed: "fill-in-the-blank", "multiple-choice", "tfng", "sentence-completion".
8. Every question MUST have an "evaluation" array of accepted correct answers in STRICT LOWERCASE.
   - Include all plausible abbreviations and number variants: ["90 metres", "90", "ninety metres", "ninety"]
   - For multiple-choice: single lowercase letter only: ["b"]
   - For TFNG: one of "true", "false", "not given"
9. Question numbers must be globally sequential across the entire test starting at 1.
10. Include an "explanation" field on at least 50% of questions.

Output ONLY the raw JSON object. No markdown fences. No preamble. No commentary.
```

---

### Validation Checklist (before deploying a new test bank)

- [ ] Valid JSON (paste into https://jsonlint.com)
- [ ] All `questionId` values are globally unique
- [ ] All `evaluation` arrays are non-empty
- [ ] All `evaluation` values are lowercase strings
- [ ] Audio URLs are publicly accessible
- [ ] Question numbers are sequential from 1
- [ ] `timeLimitSeconds` set correctly (Listening: 1800, Reading: 3600, Writing: 3600)

---

## Updating the Default Test URL

In `js/app.js`, line 14:

```javascript
defaultTestUrl: './data/sample-test.json',
```

Change this to any URL to make it the app's startup test.

Users can always override this via the **Change Test** button → Config screen.

---

## Adding New Question Types

To add a new question type (e.g., `diagram-labelling`):

1. Add the type to `schema.json` under `definitions.question.properties.type.enum`.
2. Add a new case in `js/app.js` → `renderQuestionWidget()` function.
3. Add a new widget factory function (follow the pattern of `renderFillWidget`).
4. The grader will work automatically as long as `evaluation` arrays are populated correctly.

---

## File Structure

```
ielts-simulator/
├── index.html              Main SPA shell
├── css/
│   └── main.css            All styles (no external dependencies)
├── js/
│   └── app.js              Complete application logic
├── data/
│   ├── schema.json         LLM-ready JSON schema (hand to any LLM)
│   └── sample-test.json    Bundled sample test (works offline)
└── docs/
    └── DEPLOYMENT.md       This file
```

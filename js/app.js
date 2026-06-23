/**
 * IELTS Mock Test Simulator — Core Application
 * Architecture: Pure ES6, no dependencies, static-site compatible.
 * Modules: Config → Loader → Home → Test Engine → Results
 */

'use strict';

/* ============================================================
   CONFIG — edit these defaults for your deployment
   ============================================================ */
const CONFIG = {
  /** Default remote JSON URL. Can be overridden in the config screen. */
  defaultTestUrl: './data/sample-test.json',

  /** localStorage key for persisting the custom URL */
  urlStorageKey: 'ielts_test_url',

  /** Warning threshold (seconds remaining) */
  timerWarning:  600,  // 10 min
  timerCritical: 120,  // 2 min
};

/* ============================================================
   APPLICATION STATE
   ============================================================ */
const State = {
  testData:      null,   // Full parsed JSON
  currentModule: null,   // 'listening' | 'reading' | 'writing'
  answers:       {},     // { questionId: string }
  flags:         new Set(),
  timer:         null,   // setInterval handle
  timeLeft:      0,
  submitted:     false,
  writingTaskIdx: 0,

  // Per-module derived data
  allQuestions:  [],     // flat array for current module
  currentQIdx:   0,      // index into allQuestions

  reset() {
    this.answers       = {};
    this.flags         = new Set();
    this.timeLeft      = 0;
    this.submitted     = false;
    this.writingTaskIdx= 0;
    this.allQuestions  = [];
    this.currentQIdx   = 0;
    clearInterval(this.timer);
    this.timer = null;
  }
};

/* ============================================================
   DOM HELPERS
   ============================================================ */
const $ = id => document.getElementById(id);
const screens = {
  loader:  $('screen-loader'),
  config:  $('screen-config'),
  home:    $('screen-home'),
  test:    $('screen-test'),
  results: $('screen-results'),
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

function showModal(id)  { $(id).classList.remove('hidden'); }
function hideModal(id)  { $(id).classList.add('hidden'); }

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  });
  children.flat().forEach(c => {
    if (c == null) return;
    e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  });
  return e;
}

/* ============================================================
   TIMER
   ============================================================ */
function startTimer(seconds, onTick, onExpire) {
  State.timeLeft = seconds;
  clearInterval(State.timer);

  function tick() {
    State.timeLeft--;
    onTick(State.timeLeft);
    if (State.timeLeft <= 0) {
      clearInterval(State.timer);
      onExpire();
    }
  }

  onTick(State.timeLeft);
  State.timer = setInterval(tick, 1000);
}

function formatTime(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}

function updateTimerUI(secs) {
  const el = $('timer-display');
  if (!el) return;
  el.textContent = formatTime(secs);
  el.className = 'timer-display';
  if (secs <= CONFIG.timerCritical) el.classList.add('critical');
  else if (secs <= CONFIG.timerWarning) el.classList.add('warning');
}

/* ============================================================
   DATA LOADING
   ============================================================ */
async function loadTestData(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  const data = await res.json();
  validateTestData(data);
  return data;
}

function validateTestData(data) {
  if (!data.meta)    throw new Error('Missing "meta" field.');
  if (!data.modules) throw new Error('Missing "modules" field.');
  // light structural check — full validation via schema.json
}

/* ============================================================
   SCREEN: LOADER
   ============================================================ */
async function initApp() {
  showScreen('loader');
  const statusEl = $('loader-status');

  const savedUrl = localStorage.getItem(CONFIG.urlStorageKey) || CONFIG.defaultTestUrl;

  try {
    statusEl.textContent = 'Fetching test data…';
    await new Promise(r => setTimeout(r, 600)); // deliberate pause for UX
    State.testData = await loadTestData(savedUrl);
    statusEl.textContent = `Loaded: ${State.testData.meta.title}`;
    await new Promise(r => setTimeout(r, 500));
    buildHomeScreen();
    showScreen('home');
  } catch (err) {
    console.warn('Auto-load failed:', err.message);
    showScreen('config');
    $('config-error').textContent = `Could not load: ${err.message}`;
    $('config-error').style.display = 'block';
  }
}

/* ============================================================
   SCREEN: CONFIG
   ============================================================ */
$('config-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = $('config-url-input').value.trim();
  if (!url) return;

  const btn = $('config-load-btn');
  btn.disabled = true;
  btn.textContent = 'Loading…';
  $('config-error').style.display = 'none';

  try {
    State.testData = await loadTestData(url);
    localStorage.setItem(CONFIG.urlStorageKey, url);
    buildHomeScreen();
    showScreen('home');
  } catch (err) {
    $('config-error').textContent = err.message;
    $('config-error').style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Load Test';
  }
});

$('config-use-sample').addEventListener('click', async () => {
  $('config-error').style.display = 'none';
  try {
    State.testData = await loadTestData(CONFIG.defaultTestUrl);
    buildHomeScreen();
    showScreen('home');
  } catch (err) {
    $('config-error').textContent = err.message;
    $('config-error').style.display = 'block';
  }
});

/* ============================================================
   SCREEN: HOME
   ============================================================ */
function buildHomeScreen() {
  const meta    = State.testData.meta;
  const modules = State.testData.modules;

  $('home-test-title').textContent = meta.title;
  $('home-test-id').textContent    = `ID: ${meta.id} · Created: ${meta.created}`;

  const cardContainer = $('module-cards');
  cardContainer.innerHTML = '';

  const moduleConfig = [
    {
      key:   'listening',
      icon:  '🎧',
      title: 'Listening',
      desc:  section => `${section.sections.length} section(s) · ${Math.round(section.timeLimitSeconds/60)} min`,
      qCount: m => m.sections.flatMap(s => s.questions).length,
    },
    {
      key:   'reading',
      icon:  '📖',
      title: 'Reading',
      desc:  section => `${section.passages.length} passage(s) · ${Math.round(section.timeLimitSeconds/60)} min`,
      qCount: m => m.passages.flatMap(p => p.questions).length,
    },
    {
      key:   'writing',
      icon:  '✍️',
      title: 'Writing',
      desc:  section => `${section.tasks.length} task(s) · ${Math.round(section.timeLimitSeconds/60)} min`,
      qCount: () => null,
    },
  ];

  moduleConfig.forEach(mc => {
    const moduleData = modules[mc.key];
    const card = el('div', { class: `module-card${moduleData ? '' : ' disabled'}` });

    const qc = moduleData ? mc.qCount(moduleData) : null;

    card.innerHTML = `
      <div class="module-card-icon">${mc.icon}</div>
      <div class="module-card-title">${mc.title}</div>
      <div class="module-card-meta">${moduleData ? mc.desc(moduleData) : 'Not included in this test'}</div>
      ${qc !== null ? `<span class="module-card-badge">${qc} questions</span>` : ''}
    `;

    if (moduleData) {
      card.addEventListener('click', () => startModule(mc.key));
    }

    cardContainer.appendChild(card);
  });
}

/* ============================================================
   MODULE ENTRY POINT
   ============================================================ */
function startModule(moduleKey) {
  State.reset();
  State.currentModule = moduleKey;

  switch (moduleKey) {
    case 'listening': startListening(); break;
    case 'reading':   startReading();   break;
    case 'writing':   startWriting();   break;
  }
}

/* ============================================================
   TEST CHROME (shared topbar/bottombar)
   ============================================================ */
function renderTestChrome(moduleLabel, sectionLabel) {
  $('test-module-label').textContent  = moduleLabel;
  $('test-section-label').textContent = sectionLabel;

  showScreen('test');
}

/* ============================================================
   QUESTION NAVIGATOR
   ============================================================ */
function buildQuestionNav(questions, currentIdx) {
  const nav = $('q-nav');
  nav.innerHTML = '<span class="q-nav-label">Questions</span>';

  questions.forEach((q, i) => {
    const btn = el('button', {
      class: `q-btn${i === currentIdx ? ' current' : ''}${State.answers[q.questionId] !== undefined ? ' answered' : ''}${State.flags.has(q.questionId) ? ' flagged' : ''}`,
      title: `Q${q.questionNumber}${State.flags.has(q.questionId) ? ' (flagged)' : ''}`,
      onclick: () => { State.currentQIdx = i; renderCurrentQuestion(); }
    }, String(q.questionNumber));
    nav.appendChild(btn);
  });
}

function refreshQNavBtn(idx) {
  const btns = $('q-nav').querySelectorAll('.q-btn');
  const q    = State.allQuestions[idx];
  const btn  = btns[idx];
  if (!btn || !q) return;

  btn.className = 'q-btn';
  if (idx === State.currentQIdx)                    btn.classList.add('current');
  if (State.answers[q.questionId] !== undefined)    btn.classList.add('answered');
  if (State.flags.has(q.questionId))                btn.classList.add('flagged');
}

/* ============================================================
   LISTENING MODULE
   ============================================================ */
function startListening() {
  const mod = State.testData.modules.listening;
  State.allQuestions = mod.sections.flatMap(s => s.questions);

  renderTestChrome('Listening', mod.sections[0]?.title || 'Listening');

  // Build layout: audio pane left, questions right
  const testBody = $('test-body');
  testBody.innerHTML = '';
  testBody.className = 'test-body';

  // Left: audio + section selector
  const stimPane = el('div', { class: 'pane-stimulus', id: 'audio-section-pane' });
  stimPane.style.maxWidth = '340px';
  stimPane.style.minWidth = '260px';
  stimPane.style.flexShrink = '0';

  const sectionsHtml = mod.sections.map((s, i) => `
    <div class="audio-section-item${i===0?' active-section':''}" id="asec-${i}" style="margin-bottom:20px; padding-bottom:20px; border-bottom:1px solid #E4E7EC;">
      <div style="font-size:0.8rem;font-weight:600;color:#1A3A5C;margin-bottom:8px;">${s.title}</div>
      <div class="audio-player-wrap">
        <audio controls id="audio-${i}" style="width:100%;height:36px;" preload="none">
          <source src="${s.audioUrl}">
          Your browser does not support audio.
        </audio>
      </div>
      <div class="audio-hint">Play once. Answer while listening.</div>
      ${s.transcript ? `<details style="margin-top:12px;"><summary style="font-size:0.78rem;color:#6B7280;cursor:pointer;">Show transcript (review only)</summary><p style="font-size:0.8rem;color:#374151;line-height:1.65;margin-top:8px;white-space:pre-line;">${s.transcript}</p></details>` : ''}
    </div>
  `).join('');

  stimPane.innerHTML = `
    <h2 style="font-family:'Noto Serif',serif;font-size:1.05rem;color:#1A3A5C;margin-bottom:16px;">🎧 Audio Sections</h2>
    ${sectionsHtml}
  `;

  const qPane = el('div', { class: 'pane-questions', id: 'questions-pane' });
  testBody.append(stimPane, qPane);

  buildQuestionNav(State.allQuestions, 0);
  renderCurrentQuestion();
  startTimer(
    mod.timeLimitSeconds,
    updateTimerUI,
    () => autoSubmit('Time expired for Listening module.')
  );
  buildBottomBar();
}

/* ============================================================
   READING MODULE
   ============================================================ */
function startReading() {
  const mod = State.testData.modules.reading;
  State.allQuestions = mod.passages.flatMap(p => p.questions);

  renderTestChrome('Reading', mod.passages[0]?.title || 'Reading');

  const testBody = $('test-body');
  testBody.innerHTML = '';

  const stimPane = el('div', { class: 'pane-stimulus', id: 'stimulus-pane' });
  const qPane    = el('div', { class: 'pane-questions', id: 'questions-pane' });
  testBody.append(stimPane, qPane);

  renderPassage(0);
  buildQuestionNav(State.allQuestions, 0);
  renderCurrentQuestion();
  startTimer(
    mod.timeLimitSeconds,
    updateTimerUI,
    () => autoSubmit('Time expired for Reading module.')
  );
  buildBottomBar();
}

function renderPassage(passageIdx) {
  const passage  = State.testData.modules.reading.passages[passageIdx];
  const stimPane = $('stimulus-pane');
  if (!stimPane || !passage) return;

  stimPane.innerHTML = `
    <h2>${passage.title}</h2>
    ${passage.subtitle ? `<div class="passage-subtitle">${passage.subtitle}</div>` : ''}
    <div class="passage-text">${passage.body}</div>
  `;
}

/* When user navigates questions, update passage if needed */
function getPassageIdxForQuestion(qId) {
  const mod = State.testData.modules.reading;
  if (!mod) return -1;
  return mod.passages.findIndex(p => p.questions.some(q => q.questionId === qId));
}

/* ============================================================
   WRITING MODULE
   ============================================================ */
function startWriting() {
  const mod   = State.testData.modules.writing;
  State.writingTaskIdx = 0;

  renderTestChrome('Writing', `Task ${mod.tasks[0]?.taskNumber || 1}`);

  const testBody = $('test-body');
  testBody.innerHTML = '';

  const writingPane = el('div', { class: 'pane-writing', id: 'writing-pane' });
  testBody.appendChild(writingPane);

  renderWritingTask(0);
  startTimer(
    mod.timeLimitSeconds,
    updateTimerUI,
    () => autoSubmit('Time expired for Writing module.')
  );
  buildWritingBottomBar();
}

function renderWritingTask(idx) {
  const mod  = State.testData.modules.writing;
  const task = mod.tasks[idx];
  if (!task) return;

  State.writingTaskIdx = idx;
  $('test-section-label').textContent = `Task ${task.taskNumber}`;

  const pane = $('writing-pane');
  pane.innerHTML = `
    <div class="writing-prompt-pane">
      <span class="writing-task-badge">Task ${task.taskNumber} · ${task.minimumWords}+ words · ~${task.suggestedTime} min</span>
      <h2>Task ${task.taskNumber} Prompt</h2>
      ${task.imageUrl ? `<img src="${task.imageUrl}" alt="${task.imageAlt || 'Task image'}" class="writing-prompt-image">` : ''}
      <div class="writing-prompt-text">${task.prompt}</div>
    </div>
    <div class="writing-editor-pane">
      <div class="writing-editor-header">
        <span class="writing-editor-label">Your Response</span>
        <span class="word-count-display insufficient" id="wc-display">0 / ${task.minimumWords} words</span>
      </div>
      <textarea class="writing-textarea" id="writing-ta-${task.taskId}"
        placeholder="Begin writing your response here…">${State.answers[task.taskId] || ''}</textarea>
      <div class="writing-task-nav" id="writing-task-nav"></div>
    </div>
  `;

  const ta = $(`writing-ta-${task.taskId}`);
  ta.addEventListener('input', () => {
    State.answers[task.taskId] = ta.value;
    updateWordCount(ta.value, task.minimumWords);
  });

  updateWordCount(ta.value || '', task.minimumWords);
  buildWritingTaskNav(mod.tasks, idx);
}

function buildWritingTaskNav(tasks, currentIdx) {
  const nav = $('writing-task-nav');
  nav.innerHTML = '';

  tasks.forEach((t, i) => {
    const wc = countWords(State.answers[t.taskId] || '');
    const btn = el('button', {
      class: `btn ${i === currentIdx ? 'btn-primary' : 'btn-secondary'} btn-sm`,
      onclick: () => renderWritingTask(i)
    }, `Task ${t.taskNumber} (${wc} words)`);
    nav.appendChild(btn);
  });

  nav.appendChild(el('button', {
    class: 'btn btn-danger btn-sm',
    onclick: () => showModal('modal-submit')
  }, '⏹ Submit Writing'));
}

function updateWordCount(text, minimum) {
  const wc = countWords(text);
  const el = $('wc-display');
  if (!el) return;
  el.textContent = `${wc} / ${minimum} words`;
  el.className = `word-count-display ${wc >= minimum ? 'sufficient' : 'insufficient'}`;
}

function countWords(text) {
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

function buildWritingBottomBar() {
  const bar = $('test-bottombar');
  bar.innerHTML = `
    <div class="bottombar-info">Writing module — complete both tasks within the time limit.</div>
    <button class="btn btn-danger btn-sm" onclick="showModal('modal-submit')">⏹ Submit All</button>
  `;
}

/* ============================================================
   QUESTION RENDERING (Listening & Reading)
   ============================================================ */
function renderCurrentQuestion() {
  const q      = State.allQuestions[State.currentQIdx];
  const qPane  = $('questions-pane');
  if (!qPane || !q) return;

  // Update passage if reading
  if (State.currentModule === 'reading') {
    const pIdx = getPassageIdxForQuestion(q.questionId);
    if (pIdx >= 0) renderPassage(pIdx);
  }

  // Build question card
  qPane.innerHTML = '';

  const item = el('div', { class: 'question-item active', id: `qi-${q.questionId}` });

  // Header
  const header = el('div', { class: 'question-item-header' });
  header.appendChild(el('span', { class: 'question-number-badge' }, String(q.questionNumber)));
  header.appendChild(el('div', { class: 'question-prompt' }, q.prompt));

  const flagBtn = el('button', {
    class: `flag-btn${State.flags.has(q.questionId) ? ' flagged' : ''}`,
    title: 'Flag for review',
    onclick: () => toggleFlag(q.questionId, flagBtn)
  }, '🚩');
  header.appendChild(flagBtn);
  item.appendChild(header);

  // Type-specific widget
  const widget = renderQuestionWidget(q);
  item.appendChild(widget);

  // Feedback area (hidden until submit)
  const feedback = el('div', { class: 'answer-feedback', id: `feedback-${q.questionId}` });
  item.appendChild(feedback);

  qPane.appendChild(item);

  // Navigation arrows
  const navRow = el('div', { style: 'display:flex;gap:10px;margin-top:16px;' });

  if (State.currentQIdx > 0) {
    navRow.appendChild(el('button', {
      class: 'btn btn-secondary btn-sm',
      onclick: () => navigate(-1)
    }, '← Previous'));
  }

  navRow.appendChild(el('div', { style: 'flex:1' }));

  if (State.currentQIdx < State.allQuestions.length - 1) {
    navRow.appendChild(el('button', {
      class: 'btn btn-primary btn-sm',
      onclick: () => navigate(1)
    }, 'Next →'));
  } else {
    navRow.appendChild(el('button', {
      class: 'btn btn-danger btn-sm',
      onclick: () => showModal('modal-submit')
    }, '⏹ Submit'));
  }

  qPane.appendChild(navRow);

  // Status
  const answered = Object.keys(State.answers).length;
  const total    = State.allQuestions.length;
  qPane.appendChild(el('div', {
    style: 'margin-top:14px;font-size:0.78rem;color:#6B7280;text-align:center;'
  }, `${answered} of ${total} answered`));

  buildQuestionNav(State.allQuestions, State.currentQIdx);
}

function navigate(delta) {
  State.currentQIdx = Math.max(0, Math.min(State.allQuestions.length - 1, State.currentQIdx + delta));
  renderCurrentQuestion();
}

function toggleFlag(qId, btn) {
  if (State.flags.has(qId)) {
    State.flags.delete(qId);
    btn.classList.remove('flagged');
  } else {
    State.flags.add(qId);
    btn.classList.add('flagged');
  }
  refreshQNavBtn(State.currentQIdx);
}

/* ── Widget Factories ──────────────────────────────────────── */

function renderQuestionWidget(q) {
  switch (q.type) {
    case 'fill-in-the-blank':
    case 'sentence-completion': return renderFillWidget(q);
    case 'multiple-choice':     return renderMCWidget(q);
    case 'tfng':                return renderTFNGWidget(q);
    case 'matching':            return renderMCWidget(q); // reuse MC layout
    default:                    return renderFillWidget(q);
  }
}

function renderFillWidget(q) {
  const wrap  = el('div');
  const input = el('input', {
    type:  'text',
    class: 'fill-input',
    id:    `ans-${q.questionId}`,
    placeholder: 'Type your answer…',
    value: State.answers[q.questionId] || '',
    oninput: (e) => recordAnswer(q.questionId, e.target.value.trim()),
    onkeydown: (e) => { if (e.key === 'Enter') navigate(1); }
  });
  wrap.appendChild(input);
  return wrap;
}

function renderMCWidget(q) {
  const wrap = el('div', { class: 'mc-options' });
  const labels = q.labels || [];

  labels.forEach((labelText, i) => {
    const letter     = String.fromCharCode(65 + i).toLowerCase(); // a, b, c...
    const isSelected = State.answers[q.questionId] === letter;
    const radioId    = `mc-${q.questionId}-${i}`;

    const radio = el('input', { type: 'radio', name: `mc-${q.questionId}`, id: radioId });
    radio.value   = letter;
    radio.checked = isSelected;

    const lbl = el('label', { class: `mc-label${isSelected ? ' selected' : ''}`, for: radioId },
      radio,
      labelText
    );

    radio.addEventListener('change', () => {
      wrap.querySelectorAll('.mc-label').forEach(l => l.classList.remove('selected'));
      lbl.classList.add('selected');
      recordAnswer(q.questionId, letter);
    });

    wrap.appendChild(lbl);
  });

  return wrap;
}

function renderTFNGWidget(q) {
  const options = [
    { label: 'TRUE',      val: 'true' },
    { label: 'FALSE',     val: 'false' },
    { label: 'NOT GIVEN', val: 'not given' },
  ];
  const wrap = el('div', { class: 'tfng-options' });

  options.forEach(({ label, val }) => {
    const isSelected = State.answers[q.questionId] === val;
    const btn = el('button', {
      class: `tfng-btn${isSelected ? ' selected' : ''}`,
      onclick: () => {
        wrap.querySelectorAll('.tfng-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        recordAnswer(q.questionId, val);
      }
    }, label);
    wrap.appendChild(btn);
  });

  return wrap;
}

/* ============================================================
   ANSWER RECORDING
   ============================================================ */
function recordAnswer(qId, value) {
  if (value === '' || value == null) {
    delete State.answers[qId];
  } else {
    State.answers[qId] = value;
  }
  refreshQNavBtn(State.currentQIdx);
}

/* ============================================================
   BOTTOM BAR (Listening / Reading)
   ============================================================ */
function buildBottomBar() {
  const bar = $('test-bottombar');
  bar.innerHTML = `
    <div class="bottombar-info" id="bottombar-info">
      Flagged: <span id="flag-count">0</span> · Unanswered: <span id="unanswered-count">${State.allQuestions.length}</span>
    </div>
    <div style="display:flex;gap:8px;">
      <button class="btn btn-ghost btn-sm" onclick="showModal('modal-confirm-home')">← Back to Home</button>
      <button class="btn btn-danger btn-sm" onclick="showModal('modal-submit')">⏹ Submit</button>
    </div>
  `;

  // Live stats update
  setInterval(() => {
    const flagCount       = State.flags.size;
    const unansweredCount = State.allQuestions.length - Object.keys(State.answers).length;
    const fc = $('flag-count');
    const uc = $('unanswered-count');
    if (fc) fc.textContent = flagCount;
    if (uc) uc.textContent = unansweredCount;
  }, 1000);
}

/* ============================================================
   SUBMISSION
   ============================================================ */
$('btn-submit-confirm').addEventListener('click', () => {
  hideModal('modal-submit');
  submitTest();
});

$('btn-submit-cancel').addEventListener('click', () => hideModal('modal-submit'));

$('btn-confirm-home-yes').addEventListener('click', () => {
  hideModal('modal-confirm-home');
  clearInterval(State.timer);
  buildHomeScreen();
  showScreen('home');
});
$('btn-confirm-home-no').addEventListener('click', () => hideModal('modal-confirm-home'));

function autoSubmit(reason) {
  console.log('Auto-submit:', reason);
  submitTest();
}

function submitTest() {
  clearInterval(State.timer);
  State.submitted = true;

  if (State.currentModule === 'writing') {
    buildWritingResults();
  } else {
    buildResults();
  }
  showScreen('results');
}

/* ============================================================
   GRADING ENGINE
   ============================================================ */
function gradeQuestion(q) {
  const userRaw = State.answers[q.questionId];

  if (userRaw === undefined || userRaw === null || userRaw === '') {
    return { status: 'skipped', userAnswer: '', correct: false };
  }

  const userNorm = userRaw.trim().toLowerCase();
  const accepted = (q.evaluation || []).map(a => a.trim().toLowerCase());
  const correct  = accepted.includes(userNorm);

  return { status: correct ? 'correct' : 'incorrect', userAnswer: userRaw, correct };
}

/* ============================================================
   RESULTS: LISTENING / READING
   ============================================================ */
function buildResults() {
  const mod      = State.testData.modules[State.currentModule];
  const questions = State.allQuestions;

  let totalCorrect = 0;
  let totalSkipped = 0;
  const results = questions.map(q => {
    const grade = gradeQuestion(q);
    if (grade.correct)  totalCorrect++;
    if (grade.status === 'skipped') totalSkipped++;
    return { q, grade };
  });

  // Summary
  $('result-module-name').textContent  = State.currentModule.charAt(0).toUpperCase() + State.currentModule.slice(1);
  $('result-score').textContent        = `${totalCorrect} / ${questions.length}`;
  $('result-correct-count').textContent = totalCorrect;
  $('result-incorrect-count').textContent = questions.length - totalCorrect - totalSkipped;
  $('result-skipped-count').textContent = totalSkipped;
  $('result-percent').textContent      = `${Math.round((totalCorrect / questions.length) * 100)}%`;

  // Estimate band (simplified)
  $('result-band').textContent = estimateBand(totalCorrect, questions.length);

  // Detail list
  const listEl = $('results-detail-list');
  listEl.innerHTML = '';

  results.forEach(({ q, grade }) => {
    const accepted = (q.evaluation || []);
    const icon = grade.status === 'correct' ? '✅' : grade.status === 'incorrect' ? '❌' : '—';
    const cls  = grade.status;

    const item = el('div', { class: `result-item ${cls}` });
    item.innerHTML = `
      <span class="result-icon">${icon}</span>
      <div class="result-content">
        <div class="result-q-prompt"><strong>Q${q.questionNumber}</strong> ${q.prompt}</div>
        <div class="result-answer-row">
          <span>Your answer: <span class="result-your-answer">${grade.userAnswer || '(blank)'}</span></span>
          <span>Correct: <span class="result-correct-answer">${accepted[0] || '?'}</span></span>
        </div>
        ${q.explanation ? `<div class="result-explanation">${q.explanation}</div>` : ''}
      </div>
    `;
    listEl.appendChild(item);
  });

  $('results-writing-section').classList.add('hidden');
  $('results-qa-section').classList.remove('hidden');
}

function estimateBand(correct, total) {
  const pct = correct / total;
  if (pct >= 0.90) return '8.5–9.0';
  if (pct >= 0.80) return '7.5–8.0';
  if (pct >= 0.65) return '6.5–7.0';
  if (pct >= 0.50) return '5.5–6.0';
  if (pct >= 0.35) return '4.5–5.0';
  return '< 4.5';
}

/* ============================================================
   RESULTS: WRITING
   ============================================================ */
function buildWritingResults() {
  const mod   = State.testData.modules.writing;

  $('result-module-name').textContent  = 'Writing';
  $('result-score').textContent        = '—';
  $('result-correct-count').textContent = '—';
  $('result-incorrect-count').textContent = '—';
  $('result-skipped-count').textContent = '—';
  $('result-percent').textContent      = '—';
  $('result-band').textContent         = 'Self-mark';

  const listEl = $('results-writing-list');
  listEl.innerHTML = '';

  mod.tasks.forEach(task => {
    const response = State.answers[task.taskId] || '';
    const wc       = countWords(response);
    const block    = el('div', { class: 'writing-review-block' });
    block.innerHTML = `
      <div class="writing-task-badge">Task ${task.taskNumber} · ${wc} words</div>
      <div class="writing-review-prompt">${task.prompt}</div>
      <div class="writing-review-response">${response || '<em style="color:#9CA3AF;">No response submitted.</em>'}</div>
      <div class="writing-review-wc">Word count: ${wc} (minimum: ${task.minimumWords}${wc < task.minimumWords ? ' — <span style="color:#D97706">below minimum</span>' : ' ✓'})</div>
      ${task.sampleAnswer ? `
        <details class="writing-sample-toggle">
          <summary>Show band-9 sample answer</summary>
          <div class="writing-sample-text">${task.sampleAnswer}</div>
        </details>` : ''}
    `;
    listEl.appendChild(block);
  });

  $('results-qa-section').classList.add('hidden');
  $('results-writing-section').classList.remove('hidden');
}

/* ============================================================
   RESULTS ACTIONS
   ============================================================ */
$('btn-results-home').addEventListener('click', () => {
  buildHomeScreen();
  showScreen('home');
});

$('btn-results-retake').addEventListener('click', () => {
  startModule(State.currentModule);
});

$('btn-change-url').addEventListener('click', () => {
  showScreen('config');
  $('config-url-input').value = localStorage.getItem(CONFIG.urlStorageKey) || '';
  $('config-error').style.display = 'none';
});

/* ============================================================
   BOOT
   ============================================================ */
window.showModal = showModal; // expose for inline onclick
window.hideModal = hideModal;
document.addEventListener('DOMContentLoaded', initApp);

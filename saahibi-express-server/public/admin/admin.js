const rulesListEl = document.getElementById('rules-list');
const rulesStatusEl = document.getElementById('rules-status');
const examplesListEl = document.getElementById('examples-list');
const examplesStatusEl = document.getElementById('examples-status');
const examplesTitleEl = document.getElementById('examples-title');
const ruleSearchEl = document.getElementById('rule-search');
const adminTokenEl = document.getElementById('admin-token');
const hideAllBtn = document.getElementById('hide-all');
const showAllBtn = document.getElementById('show-all');
const rulesViewEl = document.getElementById('rules-view');
const feedbackViewEl = document.getElementById('feedback-view');
const feedbackStatusEl = document.getElementById('feedback-status');
const feedbackListEl = document.getElementById('feedback-list');
const pageSubEl = document.getElementById('page-sub');
const tabButtons = [...document.querySelectorAll('.tab')];
const quizViewEl = document.getElementById('quiz-view');
const quizRulesStatusEl = document.getElementById('quiz-rules-status');
const quizRulesListEl = document.getElementById('quiz-rules-list');
const quizItemsTitleEl = document.getElementById('quiz-items-title');
const quizItemsStatusEl = document.getElementById('quiz-items-status');
const quizItemsListEl = document.getElementById('quiz-items-list');
const quizGenerateBtn = document.getElementById('quiz-generate');

const RULES_SUB = 'Show all by default — uncheck to hide from the app';
const FEEDBACK_SUB = 'Notes testers sent from the app';
const QUIZ_SUB = 'Root, structure and rule questions per card — reject anything misleading';

const SCREEN_LABELS = {
  Welcome: 'Welcome',
  FeedbackCoachmark: 'Home',
  Home: 'Home',
  CheatSheets: 'Cheat sheets',
  Chapter: 'Chapter',
  LessonIntro: 'Lesson',
  RuleExamples: 'Examples',
};

const state = {
  chapters: [],
  unassigned: [],
  selectedKey: null,
  examples: [],
  search: '',
  tab: 'rules',
  quizRules: [],
  quizPractice: 0,
  quizOpenai: false,
  quizSelectedKey: null,
  quizItems: [],
};

const TOKEN_KEY = 'saahibi-admin-token';

adminTokenEl.value = localStorage.getItem(TOKEN_KEY) || '';
adminTokenEl.addEventListener('change', () => {
  localStorage.setItem(TOKEN_KEY, adminTokenEl.value.trim());
});

function authHeaders(extra = {}) {
  const headers = { ...extra };
  const token = adminTokenEl.value.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: authHeaders({
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function matchesSearch(rule) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  return (
    rule.key.toLowerCase().includes(q) ||
    rule.title.toLowerCase().includes(q)
  );
}

function chapterTitleMatches(chapter) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  return (
    chapter.key.toLowerCase().includes(q) ||
    chapter.simpleTitle.toLowerCase().includes(q) ||
    (chapter.title || '').toLowerCase().includes(q)
  );
}

function renderRules() {
  rulesListEl.innerHTML = '';

  state.chapters.forEach((chapter, index) => {
    const titleHit = chapterTitleMatches(chapter);
    const rules = titleHit
      ? chapter.rules
      : chapter.rules.filter(matchesSearch);
    if (!rules.length && !titleHit) return;

    const wrap = document.createElement('div');
    wrap.className = `chapter-block${chapter.hidden ? ' hidden-chapter' : ''}`;

    const header = document.createElement('div');
    header.className = 'chapter-header';

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = !chapter.hidden;
    check.title = chapter.hidden
      ? 'Chapter hidden from app'
      : 'Chapter shown in app';
    check.addEventListener('change', async () => {
      const hidden = !check.checked;
      check.disabled = true;
      try {
        await api(`/api/admin/chapters/${encodeURIComponent(chapter.key)}`, {
          method: 'PUT',
          body: JSON.stringify({ hidden }),
        });
        chapter.hidden = hidden;
        renderRules();
      } catch (err) {
        check.checked = !hidden;
        rulesStatusEl.textContent = err.message;
        rulesStatusEl.classList.add('error');
      } finally {
        check.disabled = false;
      }
    });

    const label = document.createElement('div');
    label.className = 'chapter-label';
    label.innerHTML =
      `<span class="chapter-label-main"></span>` +
      `<span class="chapter-label-key"></span>`;
    label.querySelector('.chapter-label-main').textContent =
      `Chapter ${index + 1} · ${chapter.simpleTitle}`;
    label.querySelector('.chapter-label-key').textContent = chapter.key;

    header.appendChild(check);
    header.appendChild(label);
    wrap.appendChild(header);

    for (const rule of rules) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'rule-row';
      if (rule.key === state.selectedKey) row.classList.add('selected');
      if (rule.hidden) row.classList.add('hidden-rule');

      const ruleCheck = document.createElement('input');
      ruleCheck.type = 'checkbox';
      ruleCheck.checked = !rule.hidden;
      ruleCheck.title = rule.hidden ? 'Hidden from app' : 'Shown in app';
      ruleCheck.addEventListener('click', (e) => e.stopPropagation());
      ruleCheck.addEventListener('change', async () => {
        const hidden = !ruleCheck.checked;
        ruleCheck.disabled = true;
        try {
          await api(`/api/admin/rules/${encodeURIComponent(rule.key)}`, {
            method: 'PUT',
            body: JSON.stringify({ hidden }),
          });
          rule.hidden = hidden;
          renderRules();
        } catch (err) {
          ruleCheck.checked = !hidden;
          rulesStatusEl.textContent = err.message;
          rulesStatusEl.classList.add('error');
        } finally {
          ruleCheck.disabled = false;
        }
      });

      const body = document.createElement('span');
      body.innerHTML = `<span class="title"></span><span class="key"></span>`;
      body.querySelector('.title').textContent = rule.title;
      body.querySelector('.key').textContent = rule.key;

      row.appendChild(ruleCheck);
      row.appendChild(body);
      row.addEventListener('click', () => selectRule(rule.key));
      wrap.appendChild(row);
    }

    rulesListEl.appendChild(wrap);
  });

  if (state.unassigned.length) {
    const rules = state.unassigned.filter(matchesSearch);
    if (rules.length) {
      const wrap = document.createElement('div');
      wrap.className = 'chapter-block';
      const label = document.createElement('p');
      label.className = 'chapter-label chapter-label-plain';
      label.textContent = 'Unassigned';
      wrap.appendChild(label);

      for (const rule of rules) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'rule-row';
        if (rule.key === state.selectedKey) row.classList.add('selected');
        if (rule.hidden) row.classList.add('hidden-rule');

        const ruleCheck = document.createElement('input');
        ruleCheck.type = 'checkbox';
        ruleCheck.checked = !rule.hidden;
        ruleCheck.title = rule.hidden ? 'Hidden from app' : 'Shown in app';
        ruleCheck.addEventListener('click', (e) => e.stopPropagation());
        ruleCheck.addEventListener('change', async () => {
          const hidden = !ruleCheck.checked;
          ruleCheck.disabled = true;
          try {
            await api(`/api/admin/rules/${encodeURIComponent(rule.key)}`, {
              method: 'PUT',
              body: JSON.stringify({ hidden }),
            });
            rule.hidden = hidden;
            renderRules();
          } catch (err) {
            ruleCheck.checked = !hidden;
            rulesStatusEl.textContent = err.message;
            rulesStatusEl.classList.add('error');
          } finally {
            ruleCheck.disabled = false;
          }
        });

        const body = document.createElement('span');
        body.innerHTML = `<span class="title"></span><span class="key"></span>`;
        body.querySelector('.title').textContent = rule.title;
        body.querySelector('.key').textContent = rule.key;

        row.appendChild(ruleCheck);
        row.appendChild(body);
        row.addEventListener('click', () => selectRule(rule.key));
        wrap.appendChild(row);
      }
      rulesListEl.appendChild(wrap);
    }
  }

  if (!rulesListEl.children.length) {
    rulesStatusEl.textContent = 'No rules match your search.';
  }
}

async function loadRules() {
  rulesStatusEl.classList.remove('error');
  rulesStatusEl.textContent = 'Loading rules…';
  try {
    const data = await api('/api/admin/rules');
    state.chapters = data.chapters || [];
    state.unassigned = data.unassigned || [];
    rulesStatusEl.textContent =
      `${data.chapterCount ?? state.chapters.length} chapters · ` +
      `${data.hiddenChapterCount ?? 0} hidden · ` +
      `${data.ruleCount} rules · ${data.hiddenRuleCount} hidden`;
    renderRules();
  } catch (err) {
    rulesStatusEl.textContent = err.message;
    rulesStatusEl.classList.add('error');
  }
}

function renderExamples() {
  examplesListEl.innerHTML = '';
  for (const card of state.examples) {
    const el = document.createElement('label');
    el.className = `example-card${card.hidden ? ' hidden-example' : ''}`;

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = !card.hidden;
    check.addEventListener('change', async () => {
      const hidden = !check.checked;
      check.disabled = true;
      try {
        await api(
          `/api/admin/rules/${encodeURIComponent(state.selectedKey)}/examples`,
          {
            method: 'PUT',
            body: JSON.stringify({ phraseRef: card.phraseRef, hidden }),
          }
        );
        card.hidden = hidden;
        renderExamples();
        updateExamplesStatus();
      } catch (err) {
        check.checked = !hidden;
        examplesStatusEl.textContent = err.message;
        examplesStatusEl.classList.add('error');
      } finally {
        check.disabled = false;
      }
    });

    const main = document.createElement('div');
    const arabic = document.createElement('div');
    arabic.className = 'arabic';
    arabic.textContent = card.text || '(no text)';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const loc =
      card.surahId != null && card.ayahNo != null
        ? `${card.surahId}:${card.ayahNo}`
        : '—';
    const occ =
      card.occurrenceCount != null ? ` · ${card.occurrenceCount} occ.` : '';
    meta.textContent = `${loc} · ${card.phraseRef}${occ}`;
    main.appendChild(arabic);
    main.appendChild(meta);

    const badge = document.createElement('span');
    badge.className = `badge ${card.hidden ? 'off' : 'on'}`;
    badge.textContent = card.hidden ? 'Hidden' : 'Shown';

    el.appendChild(check);
    el.appendChild(main);
    el.appendChild(badge);
    examplesListEl.appendChild(el);
  }
}

function updateExamplesStatus() {
  const total = state.examples.length;
  const hidden = state.examples.filter((e) => e.hidden).length;
  examplesStatusEl.classList.remove('error');
  examplesStatusEl.textContent = `${total} examples · ${hidden} hidden · ${total - hidden} shown`;
  const has = total > 0;
  hideAllBtn.disabled = !has;
  showAllBtn.disabled = !has;
}

async function selectRule(ruleKey) {
  state.selectedKey = ruleKey;
  renderRules();

  const rule =
    state.chapters.flatMap((c) => c.rules).find((r) => r.key === ruleKey) ||
    state.unassigned.find((r) => r.key === ruleKey);

  examplesTitleEl.textContent = rule ? rule.title : 'Examples';
  examplesStatusEl.classList.remove('error');
  examplesStatusEl.textContent = 'Loading examples…';
  examplesListEl.innerHTML = '';
  hideAllBtn.disabled = true;
  showAllBtn.disabled = true;

  try {
    const data = await api(
      `/api/admin/rules/${encodeURIComponent(ruleKey)}/examples`
    );
    state.examples = data.examples || [];
    updateExamplesStatus();
    renderExamples();
  } catch (err) {
    state.examples = [];
    examplesStatusEl.textContent = err.message;
    examplesStatusEl.classList.add('error');
  }
}

async function bulkSetHidden(hidden) {
  if (!state.selectedKey || !state.examples.length) return;
  const phraseRefs = state.examples.map((e) => e.phraseRef).filter(Boolean);
  hideAllBtn.disabled = true;
  showAllBtn.disabled = true;
  examplesStatusEl.classList.remove('error');
  examplesStatusEl.textContent = hidden ? 'Hiding all…' : 'Showing all…';
  try {
    await api(
      `/api/admin/rules/${encodeURIComponent(state.selectedKey)}/examples`,
      {
        method: 'PUT',
        body: JSON.stringify({ phraseRefs, hidden }),
      }
    );
    for (const card of state.examples) card.hidden = hidden;
    updateExamplesStatus();
    renderExamples();
  } catch (err) {
    examplesStatusEl.textContent = err.message;
    examplesStatusEl.classList.add('error');
    updateExamplesStatus();
  }
}

function formatWhen(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function whoLine(note) {
  const email =
    note.email || (note.distinctId?.includes('@') ? note.distinctId : null);
  const parts = [note.name, email].filter(Boolean);
  return parts.join(' · ') || 'Unknown tester';
}

function contextLine(note) {
  const screen = SCREEN_LABELS[note.screen] || note.screen;
  const place = note.ruleTitle || note.chapterTitle;
  const when = formatWhen(note.timestamp);
  return [screen, place, when].filter(Boolean).join(' · ');
}

function renderFeedback(notes) {
  feedbackListEl.replaceChildren();
  for (const note of notes) {
    const card = document.createElement('article');
    card.className = 'feedback-card';

    const message = document.createElement('p');
    message.className = 'feedback-message';
    message.textContent = note.message || '(empty note)';

    const who = document.createElement('p');
    who.className = 'feedback-who';
    who.textContent = whoLine(note);

    const context = document.createElement('p');
    context.className = 'feedback-context';
    context.textContent = contextLine(note);

    card.append(message, who, context);
    feedbackListEl.appendChild(card);
  }
}

async function loadFeedback() {
  feedbackStatusEl.classList.remove('error');
  feedbackStatusEl.textContent = 'Loading feedback…';
  feedbackListEl.replaceChildren();
  try {
    const data = await api('/api/admin/feedback');
    if (!data.configured) {
      feedbackStatusEl.textContent =
        data.message || 'PostHog is not configured.';
      return;
    }
    const notes = data.notes || [];
    if (!notes.length) {
      feedbackStatusEl.textContent = 'No feedback yet.';
      return;
    }
    const capped = data.limit && notes.length >= data.limit;
    feedbackStatusEl.textContent = capped
      ? `Latest ${notes.length} notes`
      : `${notes.length} note${notes.length === 1 ? '' : 's'}`;
    renderFeedback(notes);
  } catch (err) {
    feedbackStatusEl.textContent = err.message;
    feedbackStatusEl.classList.add('error');
  }
}

// ---------------------------------------------------------------------------
// Quiz tab
// ---------------------------------------------------------------------------

function renderQuizRules() {
  quizRulesListEl.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'chapter-block';
  const rows = [
    ...state.quizRules,
    { key: 'practice', title: 'Practice words (cross-pollinated)', lesson: state.quizPractice, reserve: 0, rejected: 0, practice: true },
  ];
  for (const rule of rows) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'rule-row';
    if (rule.key === state.quizSelectedKey) row.classList.add('selected');
    const body = document.createElement('span');
    body.innerHTML = `<span class="title"></span><span class="key"></span>`;
    body.querySelector('.title').textContent = rule.title;
    body.querySelector('.key').textContent = rule.practice
      ? `${rule.lesson} generated on demand`
      : `${rule.key} · ${rule.ruleDimension ?? '—'} · ${rule.lesson} shown + ${rule.reserve} reserve` +
        (rule.rejected ? ` · ${rule.rejected} rejected` : '');
    const badge = document.createElement('span');
    badge.className = `badge ${rule.lesson === 0 ? 'off' : 'on'}`;
    badge.textContent = rule.lesson === 0 ? 'None' : rule.reserve > 0 ? 'Ready' : 'Shown';
    row.append(body, badge);
    row.addEventListener('click', () => selectQuizRule(rule.key));
    wrap.appendChild(row);
  }
  quizRulesListEl.appendChild(wrap);
}

async function loadQuizCoverage() {
  quizRulesStatusEl.classList.remove('error');
  quizRulesStatusEl.textContent = 'Loading coverage…';
  try {
    const data = await api('/api/admin/quiz/coverage');
    state.quizRules = data.rules || [];
    state.quizPractice = data.practice || 0;
    state.quizOpenai = Boolean(data.openai);
    const covered = state.quizRules.filter((r) => r.lesson > 0).length;
    quizRulesStatusEl.textContent =
      `${covered}/${state.quizRules.length} lessons have questions` +
      (state.quizOpenai ? '' : ' · OPENAI_API_KEY not set');
    renderQuizRules();
  } catch (err) {
    quizRulesStatusEl.textContent = err.message;
    quizRulesStatusEl.classList.add('error');
  }
}

/**
 * One question as the learner sees it: the prompt, then the options with
 * the correct one marked. `wrong` is a list of { text, tag }.
 */
function questionBlock(number, title, { correct, wrong }) {
  const el = document.createElement('div');
  el.className = 'quiz-question';
  const head = document.createElement('div');
  head.className = 'quiz-question-head';
  const num = document.createElement('span');
  num.className = 'quiz-question-num';
  num.textContent = `Q${number}`;
  const label = document.createElement('span');
  label.textContent = title;
  head.append(num, label);
  el.appendChild(head);

  const list = document.createElement('div');
  list.className = 'quiz-options';
  const right = document.createElement('span');
  right.className = 'quiz-option correct';
  right.textContent = `✓ ${correct ?? '—'}`;
  list.appendChild(right);
  for (const { text, tag } of wrong) {
    const chip = document.createElement('span');
    chip.className = 'quiz-option wrong';
    chip.textContent = text;
    if (tag) {
      const t = document.createElement('span');
      t.className = 'quiz-option-tag';
      t.textContent = tag;
      chip.appendChild(t);
    }
    list.appendChild(chip);
  }
  el.appendChild(list);
  return el;
}

function notAskedBlock(number, title) {
  const el = document.createElement('div');
  el.className = 'quiz-question off';
  const head = document.createElement('div');
  head.className = 'quiz-question-head';
  const num = document.createElement('span');
  num.className = 'quiz-question-num';
  num.textContent = `Q${number}`;
  const label = document.createElement('span');
  label.textContent = `${title}: Not asked in this lesson`;
  head.append(num, label);
  el.appendChild(head);
  return el;
}

/** Whether the selected lesson asks its rule question at all. */
function lessonAsksRule() {
  if (state.quizSelectedKey === 'practice') return true;
  const rule = state.quizRules.find((r) => r.key === state.quizSelectedKey);
  return Boolean(rule?.ruleDimension);
}

function updateQuizItemsStatus() {
  const total = state.quizItems.length;
  const rejected = state.quizItems.filter((i) => i.status === 'rejected').length;
  const approved = state.quizItems.filter((i) => i.status === 'approved').length;
  const reserve = state.quizItems.filter((i) => i.pool === 'reserve').length;
  quizItemsStatusEl.classList.remove('error');
  quizItemsStatusEl.textContent =
    `${total} items (${reserve} reserve) · ${approved} approved · ${rejected} rejected`;
  quizGenerateBtn.disabled =
    !state.quizSelectedKey || state.quizSelectedKey === 'practice' || !state.quizOpenai;
}

async function setQuizItemStatus(item, status, select) {
  select.disabled = true;
  try {
    const data = await api(`/api/admin/quiz/items/${encodeURIComponent(item._id)}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    Object.assign(item, data.item);
    renderQuizItems();
    updateQuizItemsStatus();
  } catch (err) {
    quizItemsStatusEl.textContent = err.message;
    quizItemsStatusEl.classList.add('error');
  } finally {
    select.disabled = false;
  }
}

async function regenerateQuizItem(item, button) {
  button.disabled = true;
  button.textContent = 'Regenerating…';
  try {
    const data = await api(
      `/api/admin/quiz/items/${encodeURIComponent(item._id)}/regenerate`,
      { method: 'POST' }
    );
    Object.assign(item, data.item);
    renderQuizItems();
    updateQuizItemsStatus();
  } catch (err) {
    quizItemsStatusEl.textContent = err.message;
    quizItemsStatusEl.classList.add('error');
    button.disabled = false;
    button.textContent = 'Regenerate';
  }
}

function renderQuizItems() {
  quizItemsListEl.replaceChildren();
  const asksRule = lessonAsksRule();
  for (const item of state.quizItems) {
    const q = item.questions || {};
    const el = document.createElement('div');
    el.className = `example-card quiz-card${item.status === 'rejected' ? ' hidden-example' : ''}`;

    const main = document.createElement('div');
    main.className = 'quiz-card-main';
    const arabic = document.createElement('div');
    arabic.className = 'arabic';
    arabic.textContent = item.arabic;
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent =
      `Ayah ${item.surahId}:${item.ayahNo} · root ${item.root ?? '—'}` +
      (item.rootGloss ? ` = ${item.rootGloss}` : '') +
      ` · ${item.pool}` +
      (item.features?.length ? ` · ${item.features.join(', ')}` : '');
    main.append(arabic, meta);

    if (q.rootMeaning) {
      const roots = q.rootMeaning.distractorRoots || [];
      main.appendChild(
        questionBlock(1, 'What does this mean? (root check)', {
          correct: q.rootMeaning.correct,
          wrong: (q.rootMeaning.distractors || []).map((text, i) => ({
            text,
            tag: roots[i] ? `from ${roots[i]}` : null,
          })),
        })
      );
    }
    if (q.structureMeaning) {
      main.appendChild(
        questionBlock(2, 'What does this mean? (form check)', {
          correct: q.structureMeaning.correct,
          wrong: (q.structureMeaning.distractors || []).map((text) => ({ text })),
        })
      );
    }
    if (q.rule && asksRule) {
      main.appendChild(
        questionBlock(3, q.rule.prompt, {
          correct: q.rule.correct,
          wrong: (q.rule.options || [])
            .filter((o) => o !== q.rule.correct)
            .map((text) => ({ text })),
        })
      );
    } else {
      main.appendChild(notAskedBlock(3, 'Rule question'));
    }

    const note = document.createElement('p');
    note.className = 'quiz-card-note';
    note.textContent = 'Each quick check asks one of these, with the options shuffled.';
    main.appendChild(note);

    const side = document.createElement('div');
    side.className = 'quiz-card-side';
    const select = document.createElement('select');
    for (const status of ['generated', 'approved', 'rejected']) {
      const opt = document.createElement('option');
      opt.value = status;
      opt.textContent = status;
      opt.selected = item.status === status;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => setQuizItemStatus(item, select.value, select));
    const regen = document.createElement('button');
    regen.type = 'button';
    regen.className = 'btn';
    regen.textContent = 'Regenerate';
    regen.disabled = !state.quizOpenai || item.source === 'practice';
    regen.addEventListener('click', () => regenerateQuizItem(item, regen));
    const model = document.createElement('span');
    model.className = 'quiz-card-model';
    model.textContent = item.model ?? '';
    side.append(select, regen, model);

    el.append(main, side);
    quizItemsListEl.appendChild(el);
  }
}

async function selectQuizRule(ruleKey) {
  state.quizSelectedKey = ruleKey;
  renderQuizRules();
  const rule = state.quizRules.find((r) => r.key === ruleKey);
  quizItemsTitleEl.textContent = rule ? rule.title : 'Quiz items';
  quizItemsStatusEl.classList.remove('error');
  quizItemsStatusEl.textContent = 'Loading items…';
  quizItemsListEl.replaceChildren();
  quizGenerateBtn.disabled = true;
  try {
    const data = await api(`/api/admin/quiz/${encodeURIComponent(ruleKey)}/items`);
    state.quizItems = data.items || [];
    updateQuizItemsStatus();
    renderQuizItems();
  } catch (err) {
    state.quizItems = [];
    quizItemsStatusEl.textContent = err.message;
    quizItemsStatusEl.classList.add('error');
  }
}

async function generateMissingQuizItems() {
  const ruleKey = state.quizSelectedKey;
  if (!ruleKey) return;
  quizGenerateBtn.disabled = true;
  quizItemsStatusEl.classList.remove('error');
  quizItemsStatusEl.textContent = 'Generating… this can take a minute.';
  try {
    const result = await api(`/api/admin/quiz/${encodeURIComponent(ruleKey)}/generate`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    quizItemsStatusEl.textContent =
      `Generated ${result.generated}, skipped ${result.skipped}.`;
    await Promise.all([selectQuizRule(ruleKey), loadQuizCoverage()]);
  } catch (err) {
    quizItemsStatusEl.textContent = err.message;
    quizItemsStatusEl.classList.add('error');
    quizGenerateBtn.disabled = false;
  }
}

quizGenerateBtn.addEventListener('click', generateMissingQuizItems);

function showTab(tab) {
  state.tab = tab;
  rulesViewEl.hidden = tab !== 'rules';
  feedbackViewEl.hidden = tab !== 'feedback';
  quizViewEl.hidden = tab !== 'quiz';
  pageSubEl.textContent =
    tab === 'feedback' ? FEEDBACK_SUB : tab === 'quiz' ? QUIZ_SUB : RULES_SUB;
  for (const button of tabButtons) {
    button.classList.toggle('active', button.dataset.tab === tab);
  }
  if (tab === 'feedback') loadFeedback();
  if (tab === 'quiz') loadQuizCoverage();
}

for (const button of tabButtons) {
  button.addEventListener('click', () => showTab(button.dataset.tab));
}

document.getElementById('refresh-rules').addEventListener('click', () => {
  if (state.tab === 'feedback') loadFeedback();
  else if (state.tab === 'quiz') loadQuizCoverage();
  else loadRules();
});
ruleSearchEl.addEventListener('input', () => {
  state.search = ruleSearchEl.value;
  renderRules();
});
hideAllBtn.addEventListener('click', () => bulkSetHidden(true));
showAllBtn.addEventListener('click', () => bulkSetHidden(false));

loadRules();

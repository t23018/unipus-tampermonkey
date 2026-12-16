// ==UserScript==
// @name         U校园学习辅助面板
// @name:zh-CN   U校园学习辅助面板
// @namespace    https://github.com/kohl7614/unipus-helper
// @version      0.3.1
// @description  检索本地题库与 GitHub 上的 U校园公开答案知识库
// @author       Copilot
// @match        https://u.unipus.cn/*
// @match        https://*.unipus.cn/*
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  const SETTINGS_KEY = 'unipus-study-helper-settings-v1';
  const BANK_KEY = 'unipus-study-helper-question-bank-v1';
  const defaults = {
    enabled: false,
    autoFill: false,
    autoSubmit: false,
    autoNext: false,
    autoPlayAudio: false,
    intervalSeconds: 8
  };
  let settings = { ...defaults, ...GM_getValue(SETTINGS_KEY, {}) };
  let questionBank = GM_getValue(BANK_KEY, []);
  if (!Array.isArray(questionBank)) questionBank = [];
  let remoteBooks = [];
  let running = false;
  let timer = null;
  let lastQuestionKey = '';

  GM_addStyle(`
    #unipus-study-panel {
      position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
      width: 330px; color: #1f2937; background: rgba(255,255,255,.98);
      border: 1px solid #d1d5db; border-radius: 12px;
      box-shadow: 0 12px 36px rgba(15,23,42,.18); font: 13px/1.45 Arial,sans-serif;
    }
    #unipus-study-panel.unipus-minimized .unipus-body { display: none; }
    #unipus-study-panel .unipus-head {
      display:flex; align-items:center; justify-content:space-between;
      padding:10px 12px; background:#f8fafc; border-radius:12px 12px 0 0;
      border-bottom:1px solid #e5e7eb; cursor:move;
    }
    #unipus-study-panel .unipus-head strong { font-size:14px; }
    #unipus-study-panel .unipus-body { padding:12px; max-height:70vh; overflow:auto; }
    #unipus-study-panel .unipus-grid {
      display:grid; grid-template-columns:1fr 1fr; gap:7px 10px; margin-bottom:10px;
    }
    #unipus-study-panel label { display:flex; align-items:center; gap:6px; }
    #unipus-study-panel input[type="text"], #unipus-study-panel input[type="number"], #unipus-study-panel textarea {
      width:100%; box-sizing:border-box; padding:7px 8px; border:1px solid #cbd5e1; border-radius:6px;
      font:inherit;
    }
    #unipus-study-panel textarea { min-height:54px; resize:vertical; }
    #unipus-study-panel button {
      border:0; border-radius:7px; padding:8px 10px; cursor:pointer; background:#2563eb; color:white;
    }
    #unipus-study-panel button.secondary { background:#e5e7eb; color:#111827; }
    #unipus-study-panel .unipus-actions { display:flex; gap:8px; margin-top:10px; }
    #unipus-study-panel .unipus-actions button { flex:1; }
    #unipus-study-panel pre {
      white-space:pre-wrap; word-break:break-word; max-height:180px; overflow:auto;
      background:#0f172a; color:#e2e8f0; border-radius:7px; padding:8px;
    }
  `);

  function saveSettings() {
    GM_setValue(SETTINGS_KEY, settings);
  }

  function fetchPublicText(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        timeout: 30000,
        onload(response) {
          if (response.status < 200 || response.status >= 300) {
            reject(new Error(`GitHub 返回 HTTP ${response.status}`));
            return;
          }
          resolve(response.responseText);
        },
        onerror() { reject(new Error('无法连接 GitHub，请检查网络')); },
        ontimeout() { reject(new Error('读取 GitHub 题库超时')); }
      });
    });
  }

  async function loadRemoteCatalog() {
    const select = document.getElementById('unipus-book');
    try {
      const indexUrl = 'https://raw.githubusercontent.com/Han-maker-wp/unipus-agent/main/knowledge/INDEX.md';
      const index = await fetchPublicText(indexUrl);
      const paths = new Set();
      for (const match of index.matchAll(/\]\(\.\/(.+?\.md)\)/g)) {
        paths.add(`knowledge/${match[1]}`);
      }
      remoteBooks = [...paths]
        .filter(path => !path.endsWith('/INDEX.md'))
        .map(path => ({
          path,
          name: path.split('/').pop().replace(/\.md$/i, '')
        }));
      remoteBooks.push({
        path: 'https://raw.githubusercontent.com/Tat-akat/Unipus-Leaner/main/answers.md',
        name: '新视野大学英语（第四版）视听说教程1（Tat-akat：Unit 1/3/5）'
      });
      remoteBooks.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

      select.replaceChildren(new Option('选择教材（共 ' + remoteBooks.length + ' 本）', ''));
      for (const book of remoteBooks) {
        select.add(new Option(book.name, book.path));
      }
    } catch (error) {
      select.replaceChildren(new Option('教材目录加载失败', ''));
      setOutput(`GitHub 教材目录读取失败：${error.message}`);
    }
  }

  function createPanel() {
    if (document.getElementById('unipus-study-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'unipus-study-panel';
    panel.innerHTML = `
      <div class="unipus-head">
        <strong>U校园学习辅助</strong>
        <button type="button" class="secondary" id="unipus-minimize" title="收起/展开">−</button>
      </div>
      <div class="unipus-body">
        <div class="unipus-grid">
          <label><input id="unipus-enabled" type="checkbox"> 启用观察</label>
          <label><input id="unipus-autofill" type="checkbox"> 自动填充</label>
          <label><input id="unipus-autosubmit" type="checkbox"> 允许提交</label>
          <label><input id="unipus-autonext" type="checkbox"> 提交后自动下一题</label>
          <label><input id="unipus-autoplay" type="checkbox"> 自动播放音频</label>
        </div>
        <label>GitHub 开源题库教材
          <select id="unipus-book">
            <option value="">正在读取教材目录…</option>
          </select>
        </label>
        <small>来源：Han-maker-wp/unipus-agent、Tat-akat/Unipus-Leaner（均声明 MIT）；题目仅在本机匹配。</small>
        <label>题干
          <textarea id="unipus-question" placeholder="读取当前页面题干，或在此手动输入"></textarea>
        </label>
        <label>答案
          <textarea id="unipus-answer" placeholder="输入已确认的答案，保存到本地题库"></textarea>
        </label>
        <label>检测间隔（秒）
          <input id="unipus-interval" type="number" min="3" max="300" step="1">
        </label>
        <div class="unipus-actions">
          <button type="button" id="unipus-read">读取当前题</button>
          <button type="button" id="unipus-search">查找本地题库</button>
        </div>
        <div class="unipus-actions">
          <button type="button" id="unipus-remote-search">搜索 GitHub 题库</button>
          <button type="button" id="unipus-save">保存题目和答案</button>
        </div>
        <div class="unipus-actions">
          <button type="button" id="unipus-run" class="secondary">开始观察</button>
        </div>
        <pre id="unipus-output">可选择教材搜索 GitHub 公开知识库；本地题库也可保存自己的已核实答案。</pre>
      </div>
    `;
    document.documentElement.appendChild(panel);

    const bindCheckbox = (id, key) => {
      const el = document.getElementById(id);
      el.checked = Boolean(settings[key]);
      el.addEventListener('change', () => {
        settings[key] = el.checked;
        saveSettings();
        if (key === 'enabled') running ? updateRunningState() : null;
      });
    };
    bindCheckbox('unipus-enabled', 'enabled');
    bindCheckbox('unipus-autofill', 'autoFill');
    bindCheckbox('unipus-autosubmit', 'autoSubmit');
    bindCheckbox('unipus-autonext', 'autoNext');
    bindCheckbox('unipus-autoplay', 'autoPlayAudio');

    const interval = document.getElementById('unipus-interval');
    interval.value = settings.intervalSeconds;
    interval.addEventListener('change', () => {
      settings.intervalSeconds = Math.max(3, Math.min(300, Number(interval.value) || 8));
      interval.value = settings.intervalSeconds;
      saveSettings();
    });

    document.getElementById('unipus-minimize').addEventListener('click', () => {
      panel.classList.toggle('unipus-minimized');
    });
    document.getElementById('unipus-read').addEventListener('click', readCurrentQuestion);
    document.getElementById('unipus-search').addEventListener('click', () => lookupCurrentQuestion(true));
    document.getElementById('unipus-remote-search').addEventListener('click', searchRemoteQuestionBank);
    document.getElementById('unipus-save').addEventListener('click', saveCurrentQuestion);
    document.getElementById('unipus-run').addEventListener('click', updateRunningState);

    makeDraggable(panel);
    loadRemoteCatalog();
  }

  function makeDraggable(panel) {
    const head = panel.querySelector('.unipus-head');
    let startX = 0;
    let startY = 0;
    let originRight = 18;
    let originBottom = 18;
    let dragging = false;
    head.addEventListener('mousedown', event => {
      if (event.target.closest('button')) return;
      dragging = true;
      startX = event.clientX;
      startY = event.clientY;
      originRight = parseFloat(getComputedStyle(panel).right) || 18;
      originBottom = parseFloat(getComputedStyle(panel).bottom) || 18;
    });
    document.addEventListener('mousemove', event => {
      if (!dragging) return;
      panel.style.right = `${Math.max(0, originRight - (event.clientX - startX))}px`;
      panel.style.bottom = `${Math.max(0, originBottom - (event.clientY - startY))}px`;
    });
    document.addEventListener('mouseup', () => { dragging = false; });
  }

  function setOutput(text) {
    const el = document.getElementById('unipus-output');
    if (el) el.textContent = text;
  }

  function updateRunningState() {
    running = !running;
    const button = document.getElementById('unipus-run');
    if (running) {
      settings.enabled = true;
      document.getElementById('unipus-enabled').checked = true;
      saveSettings();
      button.textContent = '停止观察';
      button.className = '';
      scheduleAnalyze();
      setOutput('观察已启动。仅在填写或提交开关打开时自动修改页面。');
    } else {
      button.textContent = '开始观察';
      button.className = 'secondary';
      if (timer) window.clearTimeout(timer);
      timer = null;
      setOutput('观察已停止。');
    }
  }

  function scheduleAnalyze() {
    if (!running) return;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      await lookupCurrentQuestion(false);
      scheduleAnalyze();
    }, settings.intervalSeconds * 1000);
  }

  function normalizeQuestion(text) {
    return String(text || '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function isVisible(element) {
    return element.offsetParent !== null;
  }

  function getCurrentQuestion() {
    const containers = [...document.querySelectorAll(
      '[class*="answer_questionBox"], [class*="questionBlockNode"], [class*="question-box"]'
    )].filter(isVisible);

    for (const container of containers) {
      const stem = container.querySelector(
        '[class*="question-stem"], [class*="questionstem"], [data-question-stem], [class*="questionTitle"]'
      );
      const text = (stem?.innerText || '').replace(/\s+/g, ' ').trim();
      if (text) return { stem: text, container };
    }

    const stem = [...document.querySelectorAll(
      '[class*="question-stem"], [class*="questionstem"], [data-question-stem], [class*="questionTitle"]'
    )].find(el => isVisible(el) && el.innerText.trim());
    if (stem) {
      return {
        stem: stem.innerText.replace(/\s+/g, ' ').trim(),
        container: stem.closest('[class*="question"]') || stem.parentElement
      };
    }
    return null;
  }

  function readCurrentQuestion() {
    const question = getCurrentQuestion();
    if (!question) {
      setOutput('未能从当前页面识别题干。请手动输入题干和答案后保存。');
      return;
    }
    document.getElementById('unipus-question').value = question.stem;
    setOutput(`已读取题干。当前本地题库共 ${questionBank.length} 条。`);
  }

  function saveCurrentQuestion() {
    const stem = document.getElementById('unipus-question').value.trim();
    const answer = document.getElementById('unipus-answer').value.trim();
    const key = normalizeQuestion(stem);
    if (!key || !answer) {
      setOutput('保存前请填写题干和答案。');
      return;
    }

    const existingIndex = questionBank.findIndex(item => item.key === key);
    const record = { key, stem, answer, updatedAt: new Date().toISOString() };
    if (existingIndex >= 0) questionBank[existingIndex] = record;
    else questionBank.push(record);
    GM_setValue(BANK_KEY, questionBank);
    setOutput(`已保存到本机题库（${questionBank.length} 条）。题库不会上传到服务器。`);
  }

  function setNativeValue(element, value) {
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    descriptor?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function applyAnswer(question, answer) {
    const container = question.container || document;
    const normalizedAnswer = normalizeQuestion(answer);
    const options = [...container.querySelectorAll('[class*="answer_option"], [class*="option"]')]
      .filter(isVisible)
      .filter(el => {
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        return text && text.length <= 300;
      });
    const matchingOption = options.find(el => normalizeQuestion(el.innerText) === normalizedAnswer);
    if (matchingOption) {
      matchingOption.click();
      return '已选择匹配选项';
    }

    const controls = [...container.querySelectorAll(
      'textarea, input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, [contenteditable="true"]'
    )].filter(isVisible);
    for (const control of controls) {
      if (control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(control.type)) {
        const label = control.labels?.[0]?.innerText ||
          control.closest('label')?.innerText ||
          control.parentElement?.innerText ||
          control.value;
        if (normalizeQuestion(label) === normalizedAnswer) {
          control.checked = true;
          control.dispatchEvent(new Event('change', { bubbles: true }));
          return '已勾选匹配选项';
        }
      } else if (control instanceof HTMLSelectElement) {
        const option = [...control.options].find(item =>
          normalizeQuestion(item.textContent) === normalizedAnswer
        );
        if (option) {
          setNativeValue(control, option.value);
          return '已选择下拉选项';
        }
      } else if (control.isContentEditable) {
        control.textContent = answer;
        control.dispatchEvent(new Event('input', { bubbles: true }));
        return '已填入文本';
      } else {
        setNativeValue(control, answer);
        return '已填入文本';
      }
    }
    return '答案已找到，但当前题型无法自动填入；请核对题干和答案。';
  }

  function submitCurrentQuestion(question) {
    if (!settings.autoSubmit) return false;
    const scope = question.container?.closest('[class*="questionBlockNode"]') ||
      question.container ||
      document;
    const submit = [...scope.querySelectorAll('button, input[type="submit"], [role="button"], span, div')]
      .filter(isVisible)
      .find(el =>
        (el.innerText || el.value || '').replace(/\s+/g, ' ').trim() === '提交' &&
        !el.disabled &&
        el.getAttribute('aria-disabled') !== 'true'
      );
    if (!submit) return false;
    submit.click();
    return true;
  }

  function waitForNextQuestion(timeoutMs = 20000) {
    return new Promise(resolve => {
      const deadline = Date.now() + timeoutMs;
      const check = () => {
        const nextButton = [...document.querySelectorAll('button, input[type="button"], [role="button"], a')]
          .filter(el => el.offsetParent !== null)
          .find(el =>
            /下一题|继续|next|continue/i.test((el.innerText || el.value || '').replace(/\s+/g, ' ')) &&
            !el.disabled &&
            el.getAttribute('aria-disabled') !== 'true'
          );

        if (nextButton) {
          nextButton.click();
          resolve('已进入下一题。');
        } else if (Date.now() >= deadline) {
          resolve('已提交，但未找到可用的“下一题/继续”按钮。');
        } else {
          window.setTimeout(check, 500);
        }
      };

      window.setTimeout(check, 1200);
    });
  }

  async function lookupCurrentQuestion(showOutput = true) {
    const question = getCurrentQuestion();
    const stem = (running
      ? question?.stem
      : document.getElementById('unipus-question').value || question?.stem || '').trim();
    const key = normalizeQuestion(stem);
    if (!key) {
      if (showOutput) setOutput('当前页面未识别到题干，请先点击“读取当前题”或手动输入。');
      return;
    }
    if (running && key === lastQuestionKey) return;

    const record = questionBank.find(item => item.key === key);
    if (!record) {
      if (showOutput) setOutput(`本地题库未找到匹配题目（${questionBank.length} 条）。先录入已确认的题目和答案。`);
      return;
    }

    document.getElementById('unipus-question').value = record.stem;
    document.getElementById('unipus-answer').value = record.answer;
    let status = '题库命中';
    if (settings.autoFill && question) {
      status = applyAnswer(question, record.answer);
      lastQuestionKey = key;
      if (settings.autoSubmit) {
        const submitted = submitCurrentQuestion(question);
        status += submitted ? '；已提交' : '；未找到可用的提交按钮';
        if (submitted && settings.autoNext) {
          status += `；${await waitForNextQuestion()}`;
        }
      }
    }
    if (showOutput) setOutput(`${status}\n答案：${record.answer}`);
  }

  function getSearchTerms(text) {
    const stopWords = new Set([
      'the', 'and', 'for', 'are', 'but', 'not', 'you', 'your', 'with', 'from',
      'that', 'this', 'what', 'which', 'when', 'where', 'who', 'why', 'how',
      'does', 'did', 'has', 'have', 'was', 'were', 'will', 'would', 'can',
      'could', 'should', 'into', 'about', 'than', 'then', 'they', 'their',
      'them', 'there', 'these', 'those', 'its', 'his', 'her', 'our'
    ]);
    const terms = new Set(
      (String(text).toLocaleLowerCase().match(/[a-z0-9]{2,}/g) || [])
        .filter(term => !stopWords.has(term))
    );
    for (const phrase of String(text).match(/[\u3400-\u9fff]{2,}/g) || []) {
      for (let size = 2; size <= Math.min(4, phrase.length); size++) {
        for (let i = 0; i <= phrase.length - size; i += size) {
          terms.add(phrase.slice(i, i + size));
        }
      }
    }
    return [...terms].slice(0, 30);
  }

  async function searchRemoteQuestionBank() {
    const bookPath = document.getElementById('unipus-book').value;
    const query = (
      document.getElementById('unipus-question').value ||
      getCurrentQuestion()?.stem ||
      ''
    ).trim();
    if (!bookPath) {
      setOutput('请先从教材列表中选择对应教材。');
      return;
    }
    const terms = getSearchTerms(query);
    if (!terms.length) {
      setOutput('请先点击“读取当前题”或输入单元、小节名或题干关键词。');
      return;
    }

    setOutput('正在读取并搜索 GitHub 开源题库…');
    try {
      const url = bookPath.startsWith('https://')
        ? bookPath
        : `https://raw.githubusercontent.com/Han-maker-wp/unipus-agent/main/${bookPath
          .split('/')
          .map(encodeURIComponent)
          .join('/')}`;
      const markdown = await fetchPublicText(url);
      const lines = markdown.split(/\r?\n/);
      const matches = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].toLocaleLowerCase();
        const score = terms.reduce((total, term) => total + (line.includes(term) ? 1 : 0), 0);
        if (score > 0) matches.push({ index: i, score });
      }
      matches.sort((a, b) => b.score - a.score || a.index - b.index);

      const excerpts = [];
      for (const match of matches) {
        let headingIndex = match.index;
        while (headingIndex > 0 && !/^#{1,4}\s/.test(lines[headingIndex])) headingIndex--;
        const start = /^#{1,4}\s/.test(lines[headingIndex])
          ? headingIndex
          : Math.max(0, match.index - 1);
        const end = Math.min(lines.length, Math.max(match.index + 4, start + 5));
        const excerpt = lines.slice(start, end).join('\n').trim();
        if (excerpt && !excerpts.includes(excerpt)) excerpts.push(excerpt);
        if (excerpts.length >= 5) break;
      }

      if (!excerpts.length) {
        setOutput(`在“${remoteBooks.find(book => book.path === bookPath)?.name || '所选教材'}”中未找到关键词匹配。`);
        return;
      }
      setOutput([
        `GitHub 题库候选内容（${excerpts.length} 条）`,
        '请根据单元、小节和题号核对；此搜索只显示参考内容，不会自动填答案或提交。',
        '',
        ...excerpts.map((excerpt, index) => `【候选 ${index + 1}】\n${excerpt}`)
      ].join('\n'));
    } catch (error) {
      setOutput(`GitHub 题库搜索失败：${error.message}`);
    }
  }

  function maybeAutoPlayAudio() {
    if (!settings.autoPlayAudio) return;
    const media = [...document.querySelectorAll('audio, video')].filter(el => el.paused);
    for (const el of media) {
      el.play().catch(() => {});
    }
  }

  createPanel();
  document.addEventListener('click', event => {
    if (settings.enabled && settings.autoFill && event.target.closest('button')) {
      window.setTimeout(maybeAutoPlayAudio, 200);
    }
  }, true);

  if (settings.enabled) {
    running = true;
    window.setTimeout(() => {
      const button = document.getElementById('unipus-run');
      if (button) {
        button.textContent = '停止观察';
        button.className = '';
      }
      scheduleAnalyze();
    }, 500);
  }
})();

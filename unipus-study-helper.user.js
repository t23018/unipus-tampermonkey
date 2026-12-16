// ==UserScript==
// @name         U校园学习辅助面板
// @name:zh-CN   U校园学习辅助面板
// @namespace    https://github.com/kohl7614/unipus-helper
// @version      0.1.2
// @description  在 U校园页面中分析题目、建议答案，并可选择自动填充或手动确认提交
// @author       Copilot
// @match        https://u.unipus.cn/*
// @match        https://*.unipus.cn/*
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  const SETTINGS_KEY = 'unipus-study-helper-settings-v1';
  const defaults = {
    enabled: false,
    autoFill: false,
    autoSubmit: false,
    autoNext: false,
    autoPlayAudio: false,
    intervalSeconds: 8,
    endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    apiKey: '',
    model: 'Qwen/Qwen2.5-7B-Instruct'
  };
  let settings = { ...defaults, ...GM_getValue(SETTINGS_KEY, {}) };
  if (!settings.endpoint) settings.endpoint = defaults.endpoint;
  if (settings.model === 'gpt-4o-mini') settings.model = defaults.model;
  let running = false;
  let timer = null;
  let lastHtml = '';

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
    #unipus-study-panel input[type="text"], #unipus-study-panel input[type="password"], #unipus-study-panel input[type="url"], #unipus-study-panel input[type="number"] {
      width:100%; box-sizing:border-box; padding:7px 8px; border:1px solid #cbd5e1; border-radius:6px;
    }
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
        <label>AI 接口地址
          <input id="unipus-endpoint" type="url" placeholder="https://api.siliconflow.cn/v1/chat/completions">
        </label>
        <label>API Key
          <input id="unipus-key" type="password" autocomplete="off">
        </label>
        <label>模型
          <input id="unipus-model" type="text" placeholder="gpt-4o-mini">
        </label>
        <label>检测间隔（秒）
          <input id="unipus-interval" type="number" min="3" max="300" step="1">
        </label>
        <div class="unipus-actions">
          <button type="button" id="unipus-analyze">分析当前题目</button>
          <button type="button" id="unipus-run" class="secondary">开始观察</button>
        </div>
        <pre id="unipus-output">请先填写 AI 接口信息，再进行分析。</pre>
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

    const bindText = (id, key, isPassword = false) => {
      const el = document.getElementById(id);
      el.value = settings[key] || '';
      el.addEventListener('change', () => {
        settings[key] = el.value.trim();
        saveSettings();
      });
      if (isPassword) el.type = 'password';
    };
    bindText('unipus-endpoint', 'endpoint');
    bindText('unipus-key', 'apiKey', true);
    bindText('unipus-model', 'model');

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
    document.getElementById('unipus-analyze').addEventListener('click', analyzeAndApply);
    document.getElementById('unipus-run').addEventListener('click', updateRunningState);

    makeDraggable(panel);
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
      await analyzeAndApply(false);
      scheduleAnalyze();
    }, settings.intervalSeconds * 1000);
  }

  function collectPageContext() {
    const main = document.querySelector('main') || document.body;
    const text = (main.innerText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 12000);

    const controls = [];
    getVisibleControls().forEach((el, index) => {
      const label = el.closest('label')?.innerText ||
        el.getAttribute('aria-label') ||
        el.previousElementSibling?.innerText ||
        el.name ||
        el.id ||
        '';
      const options = el.tagName === 'SELECT'
        ? [...el.options].map(option => option.textContent.trim()).filter(Boolean)
        : [];
      controls.push({
        index,
        domIndex: index,
        tag: el.tagName.toLowerCase(),
        type: el.type || '',
        label: label.replace(/\s+/g, ' ').trim().slice(0, 300),
        value: el.value || '',
        options
      });
    });

    const attachments = [...document.querySelectorAll('a[href]')]
      .map(link => ({ text: link.innerText.trim(), href: link.href }))
      .filter(item => item.href && /(\.(pdf|doc|docx|ppt|pptx|txt|mp3|wav)|attachment|download)/i.test(item.href))
      .slice(0, 30);

    const submitButtons = [...document.querySelectorAll('button, input[type="submit"], [role="button"]')]
      .map((el, index) => ({ index, text: (el.innerText || el.value || '').replace(/\s+/g, ' ').trim() }))
      .filter(item => /提交|保存|下一题|完成|submit|save|next|finish/i.test(item.text))
      .slice(0, 20);

    return { text, controls, attachments, submitButtons, url: location.href };
  }

  function getVisibleControls() {
    return [...document.querySelectorAll('textarea, input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select')]
      .filter(el => el.offsetParent !== null);
  }

  function aiRequest(prompt) {
    if (!settings.endpoint) return Promise.reject(new Error('请先填写 AI 接口地址'));

    const payload = {
      model: settings.model || defaults.model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: '你是英语学习辅助助手。只根据题目和页面上下文回答，不得编造缺失内容。以纯 JSON 输出，不要 Markdown。格式：{"message":"简短说明","actions":[{"domIndex":0,"value":"填入值","checked":true}],"submit":false}'
        },
        { role: 'user', content: prompt }
      ]
    };

    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: settings.endpoint,
        headers: {
          'Content-Type': 'application/json',
          ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {})
        },
        data: JSON.stringify(payload),
        timeout: 60000,
        onload(response) {
          if (response.status < 200 || response.status >= 300) {
            reject(new Error(`AI 接口错误 ${response.status}: ${response.responseText.slice(0, 300)}`));
            return;
          }
          try {
            const data = JSON.parse(response.responseText);
            const content = data.choices?.[0]?.message?.content || '';
            const match = content.match(/\{[\s\S]*\}/);
            resolve(JSON.parse(match ? match[0] : content));
          } catch (error) {
            reject(new Error(`无法解析 AI 响应：${error.message}\n${response.responseText.slice(0, 300)}`));
          }
        },
        onerror(error) { reject(new Error(error.error || 'AI 请求失败')); },
        ontimeout() { reject(new Error('AI 请求超时')); }
      });
    });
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

  function applyActions(result) {
    if (!settings.autoFill || !Array.isArray(result?.actions)) return 0;
    let applied = 0;
    const controls = getVisibleControls();

    for (const action of result.actions) {
      const el = controls[action.domIndex];
      if (!el) continue;

      if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
        el.checked = Boolean(action.checked);
        el.dispatchEvent(new Event('change', { bubbles: true }));
        applied++;
      } else if (typeof action.value === 'string') {
        setNativeValue(el, action.value);
        applied++;
      }
    }
    return applied;
  }

  function submitIfAllowed(result) {
    if (!settings.autoSubmit || result?.submit !== true) return false;
    const candidates = [...document.querySelectorAll('button, input[type="submit"], [role="button"]')]
      .filter(el => el.offsetParent !== null)
      .filter(el => /提交|submit/i.test((el.innerText || el.value || '').replace(/\s+/g, ' ')));
    const first = candidates[0];
    if (!first) return false;
    first.click();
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

  async function analyzeAndApply(showOutput = true) {
    if (!settings.enabled && showOutput) {
      setOutput('请先勾选“启用观察”或点击开始观察。');
      return;
    }
    if (!settings.endpoint) {
      setOutput(showOutput ? '请先填写 AI 接口地址。' : '等待：未填写 AI 接口地址。');
      return;
    }

    const context = collectPageContext();
    const signature = JSON.stringify({ text: context.text, controls: context.controls });
    if (signature === lastHtml && running) return;
    lastHtml = signature;

    if (showOutput) setOutput('正在分析当前页面…');
    try {
      const prompt = [
        `页面地址：${context.url}`,
        `页面文本：${context.text}`,
        `可操作控件：${JSON.stringify(context.controls)}`,
        `附件：${JSON.stringify(context.attachments)}`,
        `提交按钮：${JSON.stringify(context.submitButtons)}`,
        '请根据控件的 domIndex 返回 actions；选项题可用 checked=true；填空和评论可用 value。',
        settings.autoSubmit
          ? '用户已启用自动提交；当本题答案已完整且页面上存在提交按钮时，submit 可设为 true。'
          : 'submit 必须为 false。'
      ].join('\n');

      const result = await aiRequest(prompt);
      const applied = applyActions(result);
      const submitted = submitIfAllowed(result);
      let nextStatus = '';
      if (submitted && settings.autoNext) {
        nextStatus = await waitForNextQuestion();
      }
      setOutput([
        result.message || '分析完成。',
        `已填充/选择：${applied}`,
        `已提交：${submitted ? '是' : '否'}`,
        ...(nextStatus ? [nextStatus] : [])
      ].join('\n'));
    } catch (error) {
      setOutput(`分析失败：${error.message}`);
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

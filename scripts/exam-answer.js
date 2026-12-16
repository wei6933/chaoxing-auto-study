/*
 * 考试/测验引擎（exam-ans）作答脚本。
 *
 * 重要：本脚本只在"当前页面"作答，不做跨整页导航。
 *   - 单题模式：外层 REPL 循环，每题先 __cxExamGoto(n)（或点答题卡），
 *     waitForTimeout(3500~4500) 等新页面加载，再调用 __cxExamAnswerCurrent()。
 *   - 不要在同一个 evaluate 里 goto 后继续作答：答题卡/下一题是整页导航，
 *     JS 上下文会销毁，导致 invalid_script_result。
 *
 * 用法（在 tab.evaluate 内，async 函数）：
 *   await window.__cxExamAnswerCurrent({ letter:'C' });
 *   await window.__cxExamAnswerCurrent({ letters:'ACD' });
 *   await window.__cxExamAnswerCurrent({ text:'市场调研' });        // 单空
 *   await window.__cxExamAnswerCurrent({ fills:['市场调研','旅行社'] }); // 多空
 *   // 也可直接传字符串：'C' / 'ACD'（按当前题型自动解释）
 *
 * 可选定位：{ index: 3 } 或 { qid:'8939...' }（整卷预览页多题时用）。
 *
 * 返回：{ ok, index, qid, type, expected, actual, bad }
 *
 * 导航/交卷（点击后页面会跳转，evaluate 可能因上下文销毁而报错，属正常；
 * 外层用 try/catch 包住，随后 waitForTimeout 再读新页面）：
 *   window.__cxExamGoto(n)          点答题卡第 n 题
 *   window.__cxExamNext() / __cxExamPrev()
 *   window.__cxExamOpenPreview()    单题模式 -> 整卷预览
 *   window.__cxExamSubmit()         点"交卷"，返回弹窗文本（不自动确认）
 *   window.__cxExamConfirmSubmit()  用户要求提交时：点弹窗"确定"
 *
 * 提交前完整性校验（整卷预览页）：
 *   window.__cxExamReadAll()        返回每题答案与空缺统计
 */
(function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function qidOf(q) { return q.getAttribute('data') || q.id || ''; }

  function typeOf(q, qid) {
    const h = q.querySelector('input[name="type' + qid + '"]');
    if (h && h.value !== '') {
      const n = parseInt(h.value, 10);
      if (!isNaN(n)) return n;
    }
    const tn = q.querySelector('input[name="typeName' + qid + '"]');
    const text = (tn && tn.value) || q.innerText || '';
    if (/多选|多项/.test(text)) return 1;
    if (/填空|填写/.test(text)) return 2;
    if (/单选|单项/.test(text)) return 0;
    if (q.querySelector('textarea[id^="answerEditor"]') || q.querySelector('.edui-editor')) return 2;
    return 0;
  }

  function currentIndex(q) {
    const m = location.search.match(/[?&]start=(\d+)/);
    if (m) return parseInt(m[1], 10) + 1;
    const cur = document.querySelector('li.current');
    if (cur) {
      const n = parseInt((cur.innerText || '').trim(), 10);
      if (!isNaN(n)) return n;
    }
    return null;
  }

  async function waitReady(q, type, timeoutMs) {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeoutMs || 8000)) {
      if (!q || !document.contains(q)) { await sleep(200); continue; }
      if (type === 2) {
        const ta = q.querySelector('textarea[id^="answerEditor"]');
        const ifr = q.querySelector('iframe');
        if (ta || (ifr && ifr.contentDocument && ifr.contentDocument.body)) return true;
      } else {
        if (q.querySelector('.answerBg, span.num_option, span[class*="choice"]')) return true;
      }
      await sleep(250);
    }
    return false;
  }

  function findQuestion(spec) {
    const nodes = Array.from(document.querySelectorAll('.singleQuesId'));
    if (!nodes.length) return null;
    if (spec && spec.qid) {
      return nodes.find((q) => qidOf(q) === String(spec.qid)) || null;
    }
    if (spec && spec.index != null) {
      // 整卷预览按 DOM 顺序；单题模式只有一题
      const idx = spec.index - 1;
      if (nodes.length > 1) return nodes[idx] || null;
    }
    return nodes[0];
  }

  function optionByLetter(q, letter) {
    const bgs = Array.from(q.querySelectorAll('.answerBg'));
    for (const bg of bgs) {
      const num = bg.querySelector('span.num_option, span[class*="choice"]');
      let L = '';
      if (num) L = (num.innerText || '').replace(/[\s.、．:：]/g, '').charAt(0);
      if (!L) {
        const m = (bg.innerText || '').match(/^\s*([A-F])\s*[.、．:：]?/);
        if (m) L = m[1];
      }
      if (L === letter) return { bg, num };
    }
    return null;
  }

  function isOptionSelected(bg, num) {
    if (num && /check_answer|selected|active/.test(num.className)) return true;
    return /check_answer|selected|active/.test(bg.className);
  }

  async function clickOption(q, letter) {
    const hit = optionByLetter(q, letter);
    if (!hit) return false;
    const { bg, num } = hit;
    try { bg.scrollIntoView({ block: 'center' }); } catch (e) {}
    // 优先点字母 span（事件通常绑在这里）
    const target = num || bg;
    target.click();
    await sleep(180);
    // 若隐藏域未更新且 span 点击无效，兜底点外层
    if (!isOptionSelected(bg, num)) {
      bg.click();
      await sleep(180);
    }
    return true;
  }

  function hiddenValue(q, name) {
    const el = q.querySelector('input[name="' + name + '"]');
    return el ? el.value : '';
  }

  async function answerSingle(q, qid, letter) {
    const want = String(letter || '').toUpperCase().replace(/[^A-F]/g, '').charAt(0);
    if (!want) return { ok: false, reason: 'no letter' };
    const cur = hiddenValue(q, 'answer' + qid);
    if (cur !== want) {
      await clickOption(q, want);
      await sleep(120);
    }
    const actual = hiddenValue(q, 'answer' + qid);
    return { ok: actual === want, expected: want, actual };
  }

  async function answerMulti(q, qid, letters) {
    const want = Array.from(new Set(String(letters || '').toUpperCase().replace(/[^A-F]/g, '').split(''))).sort();
    if (!want.length) return { ok: false, reason: 'no letters' };
    // 差量同步：读当前 answers<qid>（可能尚未创建）
    let cur = hiddenValue(q, 'answers' + qid);
    let curSet = new Set((cur || '').toUpperCase().split('').filter(Boolean));

    // 先取消多余项（当前有、目标没有）
    for (const L of Array.from(curSet)) {
      if (!want.includes(L)) {
        await clickOption(q, L);
        await sleep(150);
      }
    }
    // 再补缺失项（目标有、当前没有）
    for (const L of want) {
      cur = hiddenValue(q, 'answers' + qid);
      curSet = new Set((cur || '').toUpperCase().split('').filter(Boolean));
      if (!curSet.has(L)) {
        await clickOption(q, L);
        await sleep(150);
      }
    }
    await sleep(120);
    const actual = hiddenValue(q, 'answers' + qid);
    const actualSet = new Set((actual || '').toUpperCase().split('').filter(Boolean));
    const ok = want.every((L) => actualSet.has(L)) && actualSet.size === want.length;
    return { ok, expected: want.join(''), actual };
  }

  // 填空：UEditor iframe + 隐藏 textarea 双向同步
  async function fillOne(q, qid, blankIndex, text) {
    const tas = Array.from(q.querySelectorAll('textarea[id^="answerEditor' + qid + '"]'));
    const ifrs = Array.from(q.querySelectorAll('iframe'));
    const ta = tas[blankIndex] || tas[0];
    const ifr = ifrs[blankIndex] || ifrs[0];
    const doc = ifr && ifr.contentDocument;
    const body = doc && doc.body;

    if (body) {
      try {
        body.focus();
        doc.execCommand('selectAll', false, null);
        doc.execCommand('delete', false, null);
        const inserted = doc.execCommand('insertText', false, text);
        if (!inserted) {
          // 兜底：直接写 body（纯文本）
          body.innerHTML = '';
          body.textContent = text;
        }
        body.dispatchEvent(new Event('input', { bubbles: true }));
        body.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      } catch (e) {
        body.textContent = text;
      }
    }

    if (ta) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, text);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (body) body.dispatchEvent(new Event('blur', { bubbles: true }));
    await sleep(200);

    const bodyText = body ? (body.innerText || '').replace(/\s+/g, ' ').trim() : '';
    const taVal = ta ? (ta.value || '').trim() : '';
    const ok = bodyText === text || taVal === text || bodyText.includes(text);
    return { ok, expected: text, actual: bodyText || taVal };
  }

  async function answerFill(q, qid, fills) {
    const arr = Array.isArray(fills) ? fills : [fills];
    const results = [];
    for (let i = 0; i < arr.length; i++) {
      const text = String(arr[i] == null ? '' : arr[i]).trim();
      if (!text) { results.push({ index: i, ok: false, reason: 'empty text' }); continue; }
      results.push(await fillOne(q, qid, i, text));
    }
    const ok = results.every((r) => r.ok);
    return { ok, expected: arr.join(' | '), actual: results.map((r) => r.actual).join(' | '), blanks: results };
  }

  window.__cxExamAnswerCurrent = async function (spec) {
    // 允许直接传字符串
    if (typeof spec === 'string') {
      spec = /^[A-F]+$/.test(spec.toUpperCase()) ? { letters: spec } : { text: spec };
    }
    spec = spec || {};

    const q = findQuestion(spec);
    if (!q) return { ok: false, reason: 'question node not found' };
    const qid = qidOf(q);
    const type = typeOf(q, qid);
    const ready = await waitReady(q, type, 8000);
    if (!ready) return { ok: false, reason: 'question options/editor not ready', qid, type };

    let r;
    if (spec.fills || spec.text != null) {
      r = await answerFill(q, qid, spec.fills || spec.text);
    } else if (spec.letters) {
      r = await answerMulti(q, qid, spec.letters);
    } else if (spec.letter) {
      r = await answerSingle(q, qid, spec.letter);
    } else {
      return { ok: false, reason: 'no answer spec (letter/letters/text/fills)' };
    }

    return Object.assign({
      index: spec.index || currentIndex(q),
      qid,
      type,
      ok: !!r.ok
    }, r);
  };

  // ---------- 导航（点击后整页跳转；外层 try/catch + waitForTimeout） ----------

  function clickCard(n) {
    const li = Array.from(document.querySelectorAll('li')).find((x) => {
      const t = (x.innerText || '').trim();
      return t === String(n) && x.getBoundingClientRect().width > 0;
    });
    if (!li) return { ok: false, reason: 'card li not found: ' + n };
    li.scrollIntoView({ block: 'center' });
    li.click();
    return { ok: true, n };
  }

  window.__cxExamGoto = function (n) { return clickCard(n); };

  function clickByText(re) {
    const els = Array.from(document.querySelectorAll('a,button,span'));
    const el = els.find((e) => {
      const t = (e.innerText || '').trim();
      return re.test(t) && e.getBoundingClientRect().width > 0;
    });
    if (!el) return { ok: false, reason: 'button not found' };
    el.scrollIntoView({ block: 'center' });
    el.click();
    return { ok: true, text: (el.innerText || '').trim() };
  }

  window.__cxExamNext = function () { return clickByText(/^下一题$/); };
  window.__cxExamPrev = function () { return clickByText(/^上一题$/); };
  window.__cxExamOpenPreview = function () { return clickByText(/整卷预览/); };

  // 交卷：第一步点"交卷"，只返回弹窗文本，不自动确认
  window.__cxExamSubmit = function () {
    const r = clickByText(/^交卷$/);
    return r;
  };

  // 用户明确要求提交时调用：点确认弹窗"确定"（提交前先做空缺/未答检查）
  window.__cxExamConfirmSubmit = function () {
    const pop = document.querySelector('.popDiv, .dialog, .layui-layer');
    const text = pop ? (pop.innerText || '').replace(/\s+/g, ' ').trim() : '';
    const btn = (pop && pop.querySelector('.popBottom a.confirm, a.confirm, .btn-primary')) ||
      Array.from(document.querySelectorAll('a,button')).find((e) =>
        /^确\s*定$/.test((e.innerText || '').trim()) && e.getBoundingClientRect().width > 0);
    if (!btn) return { ok: false, reason: 'confirm button not found', popText: text };
    btn.click();
    return { ok: true, popText: text };
  };

  // 整卷预览页：回读所有题答案与空缺（提交前校验）
  window.__cxExamReadAll = function () {
    const nodes = Array.from(document.querySelectorAll('.singleQuesId'));
    const items = nodes.map((q, i) => {
      const qid = qidOf(q);
      const type = typeOf(q, qid);
      let value = '';
      if (type === 1) value = hiddenValue(q, 'answers' + qid);
      else if (type === 0) value = hiddenValue(q, 'answer' + qid);
      else {
        const tas = Array.from(q.querySelectorAll('textarea[id^="answerEditor' + qid + '"]'));
        value = tas.map((ta) => (ta.value || '').trim()).join('|');
        if (!value) {
          const ifr = q.querySelector('iframe');
          value = ifr && ifr.contentDocument && ifr.contentDocument.body
            ? (ifr.contentDocument.body.innerText || '').trim() : '';
        }
      }
      return { index: i + 1, qid, type, value: (value || '').trim(), empty: !(value || '').trim() };
    });
    const empty = items.filter((x) => x.empty).map((x) => x.index);
    return {
      ok: true,
      total: items.length,
      emptyCount: empty.length,
      empty,
      byType: items.reduce((a, x) => { a[x.type] = (a[x.type] || 0) + 1; return a; }, {}),
      items
    };
  };
})();

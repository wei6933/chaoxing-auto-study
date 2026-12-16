/*
 * 考试/测验引擎（exam-ans）题目提取模板。
 *
 * 适用页面（顶层文档，一般无题目 iframe）：
 *   /exam-ans/exam/test/reVersionTestStartNew  单题模式（DOM 中通常只有 1 题）
 *   /exam-ans/mooc2/exam/preview                整卷预览（所有题在同一 DOM）
 *
 * 用法（在 tab.evaluate 中执行）：
 *   const r = await window.__cxExamExtract();
 *   // r = { ok, mode:'single'|'preview', start, count, questions:[...] }
 *   const s = await window.__cxExamSummary();   // 精简摘要（题号/题型/答案/题干前60字）
 *   const c = await window.__cxExamCard();       // 答题卡状态
 *
 * 字段：
 *   index  题号（1-based；单题模式优先用 URL start+1 / 答题卡 current）
 *   qid    .singleQuesId 的 data
 *   type   0 单选 / 1 多选 / 2 填空（取自 input[name=type<qid>]，兜底 typeName 文本）
 *   typeName / score / stem / options[{letter,text,selected}]
 *   answer 单选值；answers 多选值；fills 填空各空文本
 *
 * 注意：本脚本只读不写，不触发任何导航/保存。
 */
(function () {
  function qidOf(q) {
    return q.getAttribute('data') || q.id || '';
  }

  function typeOf(q, qid) {
    const hidden = q.querySelector('input[name="type' + qid + '"]');
    if (hidden && hidden.value !== '') {
      const n = parseInt(hidden.value, 10);
      if (!isNaN(n)) return n;
    }
    const tn = q.querySelector('input[name="typeName' + qid + '"]');
    const text = (tn && tn.value) || (q.innerText || '');
    if (/多选|多项/.test(text)) return 1;
    if (/填空|填写/.test(text)) return 2;
    if (/单选|单项/.test(text)) return 0;
    // 兜底：有填空编辑器按填空，否则按单选
    if (q.querySelector('textarea[id^="answerEditor"]') || q.querySelector('.edui-editor')) return 2;
    return 0;
  }

  function stemOf(q) {
    const el = q.querySelector('.mark_name, .question-title, h3, .Zy_TItle');
    let t = el ? el.innerText : q.innerText;
    t = (t || '').replace(/\s+/g, ' ').trim();
    // 去掉开头的 "1.(单选题,1.0分)" 之类前缀，保留题干正文
    const m = t.match(/^\d+\s*[.、．]\s*[（(]?[^）)]*[）)]?\s*[，,]?\s*\d*\.?\d*\s*分?\s*/);
    const clean = m ? t.slice(m[0].length) : t;
    return { raw: t, clean: clean.trim() };
  }

  function optionsOf(q, qid) {
    const out = [];
    const bgs = Array.from(q.querySelectorAll('.answerBg'));
    bgs.forEach((bg) => {
      const num = bg.querySelector('span.num_option, span[class*="choice"]');
      let letter = '';
      if (num) {
        letter = (num.innerText || '').replace(/[\s.、．:：]/g, '').charAt(0);
      }
      if (!letter) {
        const m = (bg.innerText || '').match(/^\s*([A-F])\s*[.、．:：]?/);
        if (m) letter = m[1];
      }
      if (!letter) return;
      const text = (bg.innerText || '')
        .replace(/^\s*[A-F]\s*[.、．:：]?\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
      const selected =
        (num && /check_answer|selected|active/.test(num.className)) ||
        /check_answer|selected|active/.test(bg.className);
      out.push({ letter, text, selected: !!selected });
    });
    return out;
  }

  function fillValuesOf(q, qid) {
    // 每个空：隐藏 textarea（id 形如 answerEditor<qid><空序号>）+ 对应 iframe body
    const tas = Array.from(q.querySelectorAll('textarea[id^="answerEditor' + qid + '"]'));
    if (!tas.length) {
      // 兜底：题目内所有 answerEditor
      tas.push(...Array.from(q.querySelectorAll('textarea[id^="answerEditor"]')));
    }
    return tas.map((ta, i) => {
      let bodyText = '';
      try {
        // UEditor 编辑 iframe 通常紧跟 textarea；取题目内第 i 个可编辑 iframe
        const ifrs = Array.from(q.querySelectorAll('iframe'));
        const ed = ifrs[i] || ifrs[0];
        if (ed && ed.contentDocument && ed.contentDocument.body) {
          bodyText = (ed.contentDocument.body.innerText || '').replace(/\s+/g, ' ').trim();
        }
      } catch (e) { /* 跨域忽略 */ }
      return {
        index: i,
        textareaId: ta.id || '',
        value: (ta.value || '').trim(),
        body: bodyText
      };
    });
  }

  function currentIndex() {
    // 1) URL start（0-based）
    const m = location.search.match(/[?&]start=(\d+)/);
    if (m) return parseInt(m[1], 10) + 1;
    // 2) 答题卡 current
    const cur = document.querySelector('li.current');
    if (cur) {
      const n = parseInt((cur.innerText || '').trim(), 10);
      if (!isNaN(n)) return n;
    }
    return null;
  }

  window.__cxExamExtract = function () {
    const nodes = Array.from(document.querySelectorAll('.singleQuesId'));
    const preview = /\/exam\/preview\b|mooc2\/exam\/preview/.test(location.pathname + location.search);
    const startIdx = currentIndex();

    const questions = nodes.map((q, i) => {
      const qid = qidOf(q);
      const type = typeOf(q, qid);
      const stem = stemOf(q);
      const options = type === 2 ? [] : optionsOf(q, qid);

      const single = q.querySelector('input[name="answer' + qid + '"]');
      const multi = q.querySelector('input[name="answers' + qid + '"]');
      const fills = type === 2 ? fillValuesOf(q, qid) : [];

      return {
        index: preview ? i + 1 : (startIdx || i + 1),
        qid,
        type,
        typeName: (q.querySelector('input[name="typeName' + qid + '"]') || {}).value || '',
        score: (q.querySelector('input[name="score' + qid + '"]') || {}).value || '',
        stem: stem.clean,
        stemRaw: stem.raw,
        options,
        answer: single ? single.value : '',
        answers: multi ? multi.value : '',
        fills
      };
    });

    return {
      ok: questions.length > 0,
      mode: preview ? 'preview' : 'single',
      start: startIdx,
      count: questions.length,
      qCount: (document.querySelector('input[name="qCount"]') || {}).value || null,
      questions
    };
  };

  window.__cxExamSummary = function () {
    const r = window.__cxExamExtract();
    if (!r.ok) return { ok: false, reason: 'no .singleQuesId on this page' };
    return {
      ok: true,
      mode: r.mode,
      count: r.count,
      list: r.questions.map((q) => ({
        index: q.index,
        type: q.type,
        qid: q.qid,
        answer: q.type === 1 ? q.answers : q.type === 2 ? q.fills.map((f) => f.body || f.value).join('|') : q.answer,
        stem: q.stem.slice(0, 60),
        letters: q.options.map((o) => o.letter).join('')
      }))
    };
  };

  // 答题卡：题号 / 是否当前 / 是否已答(active) / 是否标记
  window.__cxExamCard = function () {
    const lis = Array.from(document.querySelectorAll('li')).filter((li) => {
      const t = (li.innerText || '').trim();
      return /^\d{1,3}$/.test(t) && li.getBoundingClientRect().width > 0;
    });
    return {
      ok: true,
      total: lis.length,
      items: lis.map((li) => ({
        n: parseInt((li.innerText || '').trim(), 10),
        current: li.classList.contains('current'),
        active: li.classList.contains('active'),
        marked: !!li.querySelector('i.asMk, .asMk')
      }))
    };
  };
})();

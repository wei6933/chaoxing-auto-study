/*
 * 章节测验题目提取模板（在主页面 evaluate 执行，自动进入题目 iframe）。
 *
 * 链路：iframe#iframe -> iframe[src*="/modules/work/"]
 *       -> iframe[src*="/mooc-ans/api/work"]（题目本体）
 *
 * 返回：{ ok, qdoc, questions:[{qid,index,type,stem,options,current}] }
 * 注意：qdoc 是跨 evaluate 调用的 DOM 引用，挂在 window.__cxQuiz 上；
 *       若 iframe 重新加载，需重新调用 __cxQuizInit()。
 */
(function () {
  function findQuizDoc() {
    const cards = document.querySelector('iframe#iframe');
    const cd = cards && cards.contentDocument;
    if (!cd) return null;

    // 直接就是题目文档的情况
    if (cd.querySelector('.singleQuesId')) return cd;

    const shells = Array.from(cd.querySelectorAll('iframe[src*="/modules/work/"]'));
    for (const sh of shells) {
      const sd = sh.contentDocument;
      if (!sd) continue;
      if (sd.querySelector('.singleQuesId')) return sd;
      const inner = sd.querySelector('iframe[src*="/mooc-ans/api/work"]');
      if (inner && inner.contentDocument && inner.contentDocument.querySelector('.singleQuesId')) {
        return inner.contentDocument;
      }
    }
    return null;
  }

  function detectType(stem, liList) {
    if (/多选题|多项选择/.test(stem)) return 'multi';
    if (/判断题|判断对错/.test(stem)) return 'judge';
    if (/单选题|单项选择/.test(stem)) return 'single';
    // 兜底：判断题通常只有两个选项且 num_option 带 true/false
    const dataFlags = liList.map((li) => {
      const n = li.querySelector('.num_option');
      return n ? n.getAttribute('data') : null;
    });
    if (dataFlags.some((d) => d === 'true' || d === 'false')) return 'judge';
    return 'single';
  }

  window.__cxQuizInit = function () {
    const qd = findQuizDoc();
    if (!qd) return { ok: false, reason: 'quiz iframe not found' };

    const nodes = Array.from(qd.querySelectorAll('.singleQuesId'));
    const questions = nodes.map((node, i) => {
      const qid = node.getAttribute('data') || node.id || '';
      const stemEl = node.querySelector('.Zy_TItle, .question-title, .mark_name');
      const stem = (stemEl ? stemEl.innerText : node.innerText).replace(/\s+/g, ' ').trim();

      const liList = Array.from(node.querySelectorAll('ul li'));
      const options = liList.map((li) => {
        const num = li.querySelector('.num_option');
        const txt = li.querySelector('a.after, .after, .answerBg') || li;
        const aria = li.getAttribute('aria-label') || '';
        // 字母优先取 aria-label 开头（多选 data 常为空），其次 num_option 文本
        const m = aria.match(/^\s*([A-Z])[.、．]/);
        const letter = m ? m[1] : (num ? (num.innerText || '').trim().charAt(0) : '');
        return {
          letter,
          text: (txt.innerText || '').replace(/\s+/g, ' ').trim(),
          data: num ? num.getAttribute('data') : null,
          ariaChecked: li.getAttribute('aria-checked'),
          selected: li.classList.contains('selected') || li.classList.contains('active')
        };
      });

      const hidden = qd.getElementById('answer' + qid);
      return {
        qid,
        index: i + 1,
        type: detectType(stem, liList),
        stem,
        options,
        current: hidden ? hidden.value : ''
      };
    });

    window.__cxQuiz = { qd, questions };
    return {
      ok: true,
      count: questions.length,
      types: questions.reduce((a, q) => (a[q.type] = (a[q.type] || 0) + 1, a), {}),
      questions
    };
  };

  // 只返回精简摘要（避免大段文本撑爆工具结果）
  window.__cxQuizSummary = function () {
    const s = window.__cxQuiz;
    if (!s) return { ok: false, reason: 'not initialized' };
    return {
      ok: true,
      count: s.questions.length,
      list: s.questions.map((q) => ({
        index: q.index,
        type: q.type,
        qid: q.qid,
        current: q.current,
        stem: q.stem.slice(0, 60),
        letters: q.options.map((o) => o.letter).join('')
      }))
    };
  };
})();

/*
 * 批量作答模板（依赖 extract-quiz.js 已执行并生成 window.__cxQuiz）。
 *
 * 用法：
 *   1) 先执行 extract-quiz.js 的 __cxQuizInit()
 *   2) 注入本文件后，分批作答（建议每批 15-25 题，避免单次 evaluate 超时）：
 *        await window.__cxAnswer({ "1":"C", "2":"ABD", "56":"A" }, 1, 25)
 *      start/end 为题号（1-based，含端点）；不传则处理全部。
 *   3) 每批返回 { done, bad:[{index,expect,actual}], badCount }。
 *
 * 机制（已在真实课程验证）：
 *  - 单选/判断：点击目标 li；判断 A=true / B=false，隐藏域存 true/false。
 *  - 多选：字母在 li 的 aria-label 开头；隐藏值按点击顺序拼接，重复点击会取消。
 *    因此每题先清空所有已选项，再严格按 A→D 顺序点击。
 *  - 写入后读 #answer<qid> 校验；判断题把 true/false 归一化为 A/B。
 */
(function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function letterOf(li) {
    const aria = li.getAttribute('aria-label') || '';
    const m = aria.match(/^\s*([A-Z])[.、．]/);
    if (m) return m[1];
    const num = li.querySelector('.num_option');
    return num ? (num.innerText || '').trim().charAt(0) : '';
  }

  function isSelected(li) {
    return li.getAttribute('aria-checked') === 'true' ||
           li.classList.contains('selected') ||
           li.classList.contains('active');
  }

  function normalizeJudge(v) {
    if (v === 'true' || v === 'A') return 'A';
    if (v === 'false' || v === 'B') return 'B';
    return v;
  }

  window.__cxAnswer = async function (map, start, end) {
    const s = window.__cxQuiz;
    if (!s || !s.qd) return { ok: false, reason: 'quiz not initialized' };
    const qd = s.qd;
    const qs = s.questions;
    start = start || 1;
    end = end || qs.length;

    const results = [];
    const bad = [];

    for (const q of qs) {
      if (q.index < start || q.index > end) continue;
      const expect = (map[String(q.index)] || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!expect) { results.push({ index: q.index, skipped: true }); continue; }

      const node = qd.querySelector('.singleQuesId[data="' + q.qid + '"]') ||
                   qd.querySelector('[data="' + q.qid + '"]');
      if (!node) { bad.push({ index: q.index, reason: 'node missing' }); continue; }

      const liList = Array.from(node.querySelectorAll('ul li'));
      const byLetter = {};
      liList.forEach((li) => { const L = letterOf(li); if (L) byLetter[L] = li; });

      if (q.type === 'multi') {
        // 先清空：逐个点击当前已选项（重复点击即取消）
        for (const li of liList) {
          if (isSelected(li)) { li.click(); await sleep(120); }
        }
        // 再按 A→D 顺序选择
        for (const L of expect.split('')) {
          const li = byLetter[L];
          if (!li) { bad.push({ index: q.index, reason: 'missing option ' + L }); continue; }
          li.scrollIntoView({ block: 'center' });
          li.click();
          await sleep(150);
        }
      } else {
        // 单选 / 判断：直接点目标（若已选同项则不重复点，避免取消）
        const L = expect.charAt(0);
        const li = byLetter[L];
        if (!li) { bad.push({ index: q.index, reason: 'missing option ' + L }); continue; }
        if (!isSelected(li)) {
          li.scrollIntoView({ block: 'center' });
          li.click();
          await sleep(150);
        }
      }

      await sleep(80);
      const hidden = qd.getElementById('answer' + q.qid);
      let actual = hidden ? hidden.value : '';
      if (q.type === 'judge') actual = normalizeJudge(actual);
      const expectNorm = q.type === 'judge' ? normalizeJudge(expect.charAt(0)) : expect;
      const ok = (actual || '').toUpperCase() === expectNorm;
      if (!ok) bad.push({ index: q.index, expect: expectNorm, actual });
      results.push({ index: q.index, type: q.type, expect: expectNorm, actual, ok });
    }

    return {
      ok: bad.length === 0,
      done: results.length,
      badCount: bad.length,
      bad,
      results
    };
  };

  // 仅回读当前所有答案（刷新/保存后校验用），返回题号->值
  window.__cxReadAnswers = function () {
    const s = window.__cxQuiz;
    if (!s || !s.qd) return { ok: false, reason: 'quiz not initialized' };
    const out = {};
    for (const q of s.questions) {
      const hidden = s.qd.getElementById('answer' + q.qid);
      let v = hidden ? hidden.value : '';
      if (q.type === 'judge') v = normalizeJudge(v);
      out[q.index] = v;
    }
    return { ok: true, answers: out };
  };
})();

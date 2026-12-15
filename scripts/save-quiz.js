/*
 * 暂时保存：定位 + 真实点击 + 刷新回读校验。
 *
 * 重要：保存按钮的 onclick="noSubmit()" 中 noSubmit 定义在 jQuery ready
 * 闭包内，外部 window.noSubmit 为 undefined；合成 click / dispatchEvent /
 * eval 调用都不会真正发保存请求。因此本脚本只负责"滚动到按钮并返回定位
 * 信息"，真正点击必须由 browser-operator 用 AX 真实点击：
 *
 *   1) await window.__cxLocateSave()
 *   2) tab.getState() 找到文本为"暂时保存"的元素索引
 *   3) await tab.click(最新索引)
 *   4) 等待约 1-2s 页面 reload，重新 __cxQuizInit()
 *   5) await window.__cxVerify(map) 比对刷新后答案
 *
 * 严禁点击"提交"。点击前核对 AX 文本确实是"暂时保存/暂存"。
 */
(function () {
  function collectDocs() {
    const docs = [];
    const cards = document.querySelector('iframe#iframe');
    const cd = cards && cards.contentDocument;
    if (cd) {
      docs.push(cd);
      cd.querySelectorAll('iframe').forEach((f) => {
        try {
          if (f.contentDocument) docs.push(f.contentDocument);
        } catch (e) { /* 跨域忽略 */ }
      });
    }
    return docs;
  }

  window.__cxLocateSave = function () {
    const docs = collectDocs();
    const candidates = [];
    for (const d of docs) {
      const els = Array.from(d.querySelectorAll('a,button,input[type=button],span'));
      for (const el of els) {
        const text = (el.innerText || el.value || '').trim();
        if (/^(暂时保存|暂存|保存答案|保存)$/.test(text)) {
          const r = el.getBoundingClientRect();
          candidates.push({
            text,
            tag: el.tagName,
            cls: el.className,
            onclick: el.getAttribute('onclick') || '',
            visible: r.width > 0 && r.height > 0,
            rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
          });
          try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
        }
      }
    }
    return { ok: candidates.length > 0, count: candidates.length, candidates };
  };

  // 刷新后校验：map 为题号->期望字母串（判断 A/B）
  window.__cxVerify = function (map) {
    const s = window.__cxQuiz;
    if (!s || !s.qd) return { ok: false, reason: 'quiz not initialized after reload' };
    const bad = [];
    for (const q of s.questions) {
      const expect = (map[String(q.index)] || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!expect) continue;
      const hidden = s.qd.getElementById('answer' + q.qid);
      let actual = hidden ? hidden.value : '';
      if (q.type === 'judge') {
        actual = actual === 'true' ? 'A' : actual === 'false' ? 'B' : actual;
      }
      if ((actual || '').toUpperCase() !== expect) {
        bad.push({ index: q.index, expect, actual });
      }
    }
    return { ok: bad.length === 0, badCount: bad.length, bad };
  };
})();

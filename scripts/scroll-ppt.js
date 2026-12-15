/*
 * PPT/文档任务点分步滚动模板（在主页面 evaluate 执行）。
 *
 * 背景：真正的滚动容器在 iframe#iframe -> iframe.ans-attach-online
 *       -> iframe[src*="screen/file"] 内部；完成标记在外层 .ans-attach-ct。
 *
 * 用法（browser-operator 的 tab.evaluate，字符串形式）：
 *   1) 初始化：  window.__cxPptInit()
 *   2) 循环：    每步 await sleep(800) 后调用 window.__cxPptStep(i)，i=0..steps-1
 *   3) 校验：    window.__cxPptCheck()
 * 若一次 evaluate 能等待 15s 以上，也可直接 await window.__cxPptRun()。
 * iframe 刷新/切换小节后必须重新 init。
 */
(function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function findCardsDoc() {
    const f = document.querySelector('iframe#iframe');
    return f && f.contentDocument ? f.contentDocument : null;
  }

  function findFileScroller(onlineFrame) {
    const od = onlineFrame && onlineFrame.contentDocument;
    if (!od) return null;
    const file = od.querySelector('iframe[src*="screen/file"]');
    if (!file || !file.contentDocument) return null;
    const d = file.contentDocument;
    return d.scrollingElement || d.documentElement || d.body;
  }

  window.__cxPptInit = function (steps) {
    steps = steps || 14;
    const rd = findCardsDoc();
    if (!rd) return { ok: false, reason: 'no iframe#iframe' };

    const cts = Array.from(rd.querySelectorAll('.ans-attach-ct'));
    const items = cts
      .map((ct, idx) => {
        const online = ct.querySelector('iframe.ans-attach-online');
        const scroller = online ? findFileScroller(online) : null;
        return {
          idx,
          ct,
          online,
          scroller,
          finished: ct.classList.contains('ans-job-finished'),
          max: scroller ? scroller.scrollHeight - scroller.clientHeight : 0
        };
      })
      .filter((x) => x.online);

    // 优先处理未完成且可滚动的第一个；已完成的跳过
    const target = items.find((x) => !x.finished && x.scroller && x.max > 0) ||
                   items.find((x) => x.scroller);

    window.__cxPpt = { rd, items, target, steps, i: 0 };
    if (!target) {
      return {
        ok: false,
        reason: 'no scrollable ppt',
        count: items.length,
        finished: items.filter((x) => x.finished).length
      };
    }
    return {
      ok: true,
      idx: target.idx,
      steps,
      max: target.max,
      finishedBefore: target.finished
    };
  };

  window.__cxPptStep = function (i) {
    const s = window.__cxPpt;
    if (!s || !s.target) return { ok: false, reason: 'not initialized' };
    const t = s.target;
    const ratio = (i + 1) / s.steps;
    t.scroller.scrollTop = Math.round(t.max * ratio);
    t.scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
    s.i = i + 1;
    return { ok: true, step: s.i, scrollTop: t.scroller.scrollTop, max: t.max };
  };

  window.__cxPptCheck = function () {
    const s = window.__cxPpt;
    if (!s) return { ok: false, reason: 'not initialized' };
    // 重新读取外层类名（可能已被平台更新）
    const ct = s.target.ct;
    const finished = ct.classList.contains('ans-job-finished');
    return {
      ok: true,
      finished,
      cls: ct.className,
      scrollTop: s.target.scroller.scrollTop,
      max: s.target.max
    };
  };

  window.__cxPptRun = async function (steps, waitMs) {
    const init = window.__cxPptInit(steps);
    if (!init.ok) return init;
    const n = init.steps;
    for (let i = 0; i < n; i++) {
      window.__cxPptStep(i);
      await sleep(waitMs || 800);
    }
    await sleep(2000);
    return window.__cxPptCheck();
  };
})();

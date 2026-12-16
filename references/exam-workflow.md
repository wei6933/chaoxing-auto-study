# 正式考试 / 测验引擎（exam-ans）工作流

> 适用：URL 含 `/exam-ans/exam/test/reVersionTestStartNew`、`/exam-ans/mooc2/exam/preview`、`/exam-ans/exam/test/look` 的"考试/测验"（页面标题可能叫"考试"，但用户澄清它是**测验**，仍按本流程处理）。
> 与章节测验（`/mooc-ans/api/work`，iframe 内、"暂时保存"按钮、`noSubmit()`）是**两套引擎**，选择器与保存方式不同，不要混用。

## 目录

1. 两种引擎怎么区分
2. 进入考试与 URL 参数
3. DOM 速查（题目 / 题型 / 答案域 / 选项 / 填空 / 答题卡）
4. 作答机制（单选 / 多选 / 填空 UEditor）
5. 保存与答题卡状态（切题保存、active 判据）
6. 推荐执行架构：外层循环 + 每题整页导航（重要）
7. 整卷预览模式（批量提取 / 批量点击，但保存不可靠）
8. 交卷流程（按用户指令，不阻拦）
9. 答案核实、存疑标注与汇报
10. 故障恢复

---

## 1. 两种引擎怎么区分

| 维度 | 章节测验 / 作业（work） | 考试 / 测验（exam） |
|---|---|---|
| URL | `/mooc-ans/api/work`、`/exam-ans/...` 少见 | `/exam-ans/exam/test/reVersionTestStartNew` |
| 位置 | `iframe#iframe` → `/modules/work/` → `/mooc-ans/api/work` | **顶层文档**（一般无题目 iframe） |
| 题号容器 | `.singleQuesId` | `.singleQuesId`（相同） |
| 单选答案域 | `#answer<qid>` | `input[name="answer<qid>"]`（单数） |
| 多选答案域 | `#answer<qid>`（点击顺序拼接） | `input[name="answers<qid>"]`（**复数**，未作答时可能不存在） |
| 填空 | 普通 input/textarea（视版本） | **UEditor 富文本**：隐藏 textarea + iframe 编辑区 |
| 保存 | "暂时保存"按钮 + `noSubmit()`，点击后 reload | **自动保存**（选择/切题即保存），无显式"保存"按钮；整卷预览页的保存按钮常被隐藏 |
| 翻页 | 一般一页全显 | 单题模式：上一题/下一题 + 右侧答题卡，**切题是整页导航** |
| 提交 | "提交"按钮（用户要求时执行） | 整卷预览页"交卷" → "确认交卷？"弹窗（按用户指令直接提交，不反复确认） |

判断不准时，先 `location.href` 看路径，再 `document.querySelectorAll('.singleQuesId').length`（单题模式为 1，整卷预览为总题数）。

## 2. 进入考试与 URL 参数

- 从课程页"测验/考试"入口进入，或用户直接给的 `reVersionTestStartNew` 链接。参数含 `courseId / classId / tId(testPaperId) / id(testUserRelationId) / cpi / enc / openc`，**不要硬编码**，从当前 URL 解析。
- `start=N`：当前题号偏移，**0-based**（`start=0` 是第 1 题，`start=1` 是第 2 题）。答题卡跳转/下一题会改变它。
- `remainTimeParam`：剩余秒数（单场倒计时）；`relationAnswerLastUpdateTime`：最近保存时间戳。
- 若跳登录页（`passport2.chaoxing.com/login`），暂停并请用户手动登录，不代填凭据。
- 考试窗口可能很长（如"2026-12-16 13:40 至 2026-12-20 23:55"），`remainTimeParam` 只是单场计时；以页面实际提示为准。

## 3. DOM 速查

每题 `.singleQuesId`，`getAttribute('data')` 为 qid。

```js
// 题型（0 单选 / 1 多选 / 2 填空），另有 typeName<qid> 文本、score<qid> 分值
const type = q.querySelector('input[name="type'+qid+'"]')?.value;

// 题干：.mark_name（含"1.(单选题,1.0分)"前缀）或 h3
const stem = (q.querySelector('.mark_name') || q.querySelector('h3'))?.innerText;

// 选项：外层 div.answerBg；单选额外有 singleoption，多选有 multipleoption
q.querySelectorAll('.answerBg');
// 字母在选项文本开头（"A 差异性营销战略"），也可从内部 span 取 data
// 可点击字母元素：span.num_option，类名两种都可能：
//   saveSingleSelect choice<qid>   （旧版）
//   addChoice        choice<qid>   （新版）
// 选中态加在该 span 上：check_answer（不是外层 answerBg）

// 答案域
q.querySelector('input[name="answer'+qid+'"]');   // 单选，值 "C"
q.querySelector('input[name="answers'+qid+'"]');  // 多选，值 "ACD"（可能动态创建）

// 填空（UEditor）
const ta = q.querySelector('textarea[id^="answerEditor"+qid+"]"); // 如 answerEditor8939845491
// ta 通常 display:none、height:0；真正编辑区是 div.edui-editor（id 如 edui19）
// 编辑 iframe：q.querySelector('iframe')，其 contentDocument.body 为可编辑区
```

答题卡（右侧）：

```js
// 所有数字 li（题号 1..N）；当前题含 current，已答含 active
[...document.querySelectorAll('li')]
  .filter(li => /^\d{1,2}$/.test(li.innerText.trim()) && li.getBoundingClientRect().width>0);
// 已答判据：li.className.includes('active')
// 注意：当前题可能只有 current 而暂时没有 active，切走后才补 active
```

按钮：

- 单题模式底部：`a.completeBtn`（文本"整卷预览"）、"上一题"、"下一题"（`a.jb_btn`）。
- 整卷预览页：`a.completeBtn`（文本"交卷"）、"返回"（`a.subBack`）；`.saveButtonClass` 保存按钮通常 `display:none`。
- 交卷确认弹窗：`.popDiv`（文本"确认交卷？"），确定按钮 `.popBottom a.confirm`（文本"确定"）。

## 4. 作答机制

### 4.1 单选

1. 找到文本以目标字母开头的 `.answerBg`。
2. 优先点击其内部 `span.num_option, span[class*="choice"]`（事件绑定在字母 span 上）；找不到再点外层 `.answerBg`。
3. 点击后读 `input[name="answer<qid>"]`，值应为该字母；选中 span 出现 `check_answer`。
4. 已选同项时不要重复点击（单选一般不取消，但避免触发额外请求）。

### 4.2 多选（差量点击，顺序无关）

- 答案域是复数 `answers<qid>`，值为字母拼接（如 `ACD`）；首次作答时该 input 可能不存在，点击后由页面创建。
- 重复点击已选项会**取消**。因此不要"先清空再按序点"，而是做**差量同步**：
  1. 读当前值 `cur`（不存在视为空）。
  2. 目标 `want`：当前有、目标没有的字母 → 点击取消；目标有、当前没有的字母 → 点击选中。
  3. 每次点击后短暂等待（120–180ms），最后回读 `answers<qid>` 与目标一致。
- 字母可能到 F（如 6 个选项），正则用 `[A-F]`。

### 4.3 填空（UEditor，不能只改 textarea）

直接 `textarea.value = x` 会被 UEditor 初始化/同步覆盖（实测第 69 题写入后被清空）。正确做法是模拟真实输入并双向同步：

```js
const q = document.querySelector('.singleQuesId');
const ifr = q.querySelector('iframe');
const doc = ifr.contentDocument, body = doc.body;
body.focus();
doc.execCommand('selectAll', false, null);
doc.execCommand('delete', false, null);
doc.execCommand('insertText', false, '市场调研');   // 最接近真实键盘输入
body.dispatchEvent(new Event('input', {bubbles:true}));
body.dispatchEvent(new KeyboardEvent('keyup', {bubbles:true}));
// 同步隐藏 textarea（原生 setter，绕过框架赋值拦截）
const ta = q.querySelector('textarea[id^="answerEditor"+qid+"]');
const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set;
setter.call(ta, '市场调研');
ta.dispatchEvent(new Event('input', {bubbles:true}));
ta.dispatchEvent(new Event('change', {bubbles:true}));
body.dispatchEvent(new Event('blur', {bubbles:true}));
```

- 若 `window.UE` / `$EDITORUI` 可用，也可 `UE.getEditor(id).setContent(text)` + `sync()`；但实测全局实例可能未注册（`UE===undefined`、`$EDITORUI` 为空对象），**优先用 iframe + execCommand**。
- 多空题：每题可能有多个 `answerEditor<qid><空序号>` 与多个 iframe，按空序号逐个处理；`blankNum<qid>` 记录空数。
- 切题后回读 iframe body 文本，确认内容已持久化（服务器回显）。

### 4.4 题型判定

优先 `type<qid>` 隐藏域：`0` 单选、`1` 多选、`2` 填空；兜底用 `typeName<qid>` 文本（"单选题/多选题/填空题"）与选项数量。不要只靠题干正则。

## 5. 保存与答题卡状态

- 考试页通常开启自动保存（如 `examAttachAutoSave=1`、`examTimedSaveThreshold=1`）。**选择选项、切换题目时自动保存**，一般没有显式"保存"按钮。
- 答题卡 `active` 是"已保存/已作答"的前端标记；**当前题可能只有 `current`，切到别的题后才补 `active`**。因此：
  - 判据：切走该题后，答题卡对应 `li.className` 含 `active`。
  - 仅在当前题看到 `current` 而无 `active`，不代表没保存；用"跳到下一题/上一题再回读"确认。
- 整卷预览页的"保存"按钮 `.saveButtonClass` 常为 `display:none`，且在预览页批量点击后答题卡 active 可能不更新；**预览页适合一次性读题/读答案，不适合作为唯一写入与保存路径**。可靠写入走单题模式 + 切题。
- 切题方式：点"下一题/上一题"，或点答题卡题号；二者都会触发当前题保存并产生**整页导航**（URL `start` 变化、JS 上下文销毁）。

## 6. 推荐执行架构：外层循环 + 每题整页导航（重要）

**不要在一次 `tab.evaluate` 里循环多题并跨整页导航**：导航会销毁页面 JS 上下文，Promise 被 reject，工具报 `invalid_script_result / renderer returned an invalid BUA page script result`，且无法保证后续题执行。

正确结构是**外层 REPL 循环**，每题分两次 evaluate，中间用 `waitForTimeout` 等新页面加载：

```js
// 外层（omni REPL）：禁止 let/const/var，用直接赋值
for (idx = 0; idx < targets.length; idx++) {
  n = targets[idx];
  // 1) 点答题卡跳转（点击后导航，evaluate 通常能同步返回）
  await examTab.evaluate(String.raw`
    var li=[].slice.call(document.querySelectorAll('li'))
      .find(x => (x.innerText||'').trim()==='${n}' && x.getBoundingClientRect().width>0);
    if(li) li.click();
  `);
  await examTab.waitForTimeout(3500);   // 等题目/选项/编辑器渲染
  // 2) 在新页面作答（内部轮询就绪，不做导航）
  r = await examTab.evaluate(String.raw`
    return (async function(){
      // 等待 .singleQuesId 与选项/iframe 就绪（最多 ~8s）
      // 单选/多选/填空写入并回读
      return {n:${n}, value:..., checked:...};
    })();
  `);
  results.push(r);
}
// 3) 最后一题作答后，跳到相邻题（如点"上一题/下一题"或答题卡）触发其保存
```

要点：

- 每次导航后 AX 索引失效；本流程只用 DOM evaluate，不依赖 AX 索引。
- 单题等待：选项题等 `.answerBg` 出现；填空题等 `iframe.contentDocument.body` 可用（UEditor 初始化可能要 3–5s）。
- 批量规模：一个外层 cell 建议 3–5 题（约 15–30s），避免 60s 整 cell 超时；分多个 cell 推进。
- 每题返回 `{n, qid, type, value, checked, ok}`，最后汇总；失败题单独重试，不盲目重放已成功的题。
- 脚本模板：[scripts/exam-extract.js](../scripts/exam-extract.js)、[scripts/exam-answer.js](../scripts/exam-answer.js)。

## 7. 整卷预览模式

- 入口：单题模式点 `a.completeBtn`（文本"整卷预览"）；URL 变为 `/exam-ans/mooc2/exam/preview?...`，`qCount = 总题数`，所有题在同一 DOM。
- 用途：
  - **一次性提取全部题干/选项/当前答案**（`__cxExamExtract()`），比逐题翻页快。
  - 提交前做完整性校验：单选 `answer`、多选 `answers`、填空 iframe/textarea 非空计数。
- 限制：
  - 预览页保存按钮隐藏；批量 `.click()` 后隐藏域可能更新，但不保证服务端持久化、答题卡 active 也可能不刷新。
  - 若在预览页写了答案，最终仍建议回到单题模式逐题切题保存，或至少在提交前确认服务器回显。
- "返回"按钮：`a.subBack`（文本"返回"），回到单题模式。

## 8. 交卷流程（按用户指令，不主动阻拦）

- 用户说"完成/做完/提交/交卷/提交考试"即视为明确指令，直接执行到提交，**不再要求二次确认或额外授权**；只有用户明确说"先保存/暂存/不要提交"时才只保存。
- 提交前自动做完整性检查（防误交，不是阻拦）：
  1. 用 `__cxExamReadAll()` 确认 N 题全部有答案、无空缺；
  2. 确认答题卡无未答标记（当前题切走后再看）；
  3. 有缺失先补答；若弹窗提示"还有 X 题未作答"，先告知用户，用户仍要求提交则按其指令继续。
- 交卷步骤（整卷预览页）：
  1. 点 `a.completeBtn`（文本"交卷"）；
  2. 读取 `.popDiv` 文本；若有"还有 X 题未作答"警告，先补答或告知；
  3. 点 `.popBottom a.confirm`（文本"确定"）；
  4. 等待跳转 `/exam-ans/exam/test/look?...`，页面出现"交卷成功"即完成；成绩可能即时显示或待教师批阅。
- 若弹出"确认提交/二次确认"，读清文本后按用户指令点击，不连续盲点。
- 交卷通常不可撤回；用户主动问起后果时一句话说明即可，不因此拒绝其已明确下达的提交指令。
- 交卷后若用户要求查分/复盘，`look` 页可能有字体混淆（`d039dd4b` 之类），按 SKILL.md 第 5.2 节 canvas 视觉识别，不做字体解码。

## 9. 答案核实、存疑标注与汇报

- 优先教材/课件原文、官方文件、权威题库；同源题库站（如剥豆豆等）可核对题干与选项，但**通常不直接给答案**，不能把题库站当权威答案源。
- 多选题漏选/错选均不得分；填空按教材术语填写（如"市场调研""集中性""提醒性广告策略"），近义词可能被判错，拿不准时在汇报中给出备选。
- 每题答案按**题号**映射，写入时用 qid 定位；题号顺序与 qid 的对应关系以当前 DOM 为准，不要假设两次考试顺序一致。
- 汇报模板：

```
【考试名称】<名称>
- 题量：N（单选 a / 多选 b / 填空 c），已全部作答并自动保存。
- 状态：已交卷（时间）/ 仅保存未交卷（用户要求暂存）。
- 推断/建议复核：第 x、y 题（原因 + 备选答案）。
- 备注：<监考开关、倒计时、保存异常、字体混淆等>
```

## 10. 故障恢复

| 现象 | 原因 / 处理 |
|---|---|
| `invalid_script_result` / 页面上下文销毁 | 在一个 evaluate 内跨整页导航；改为外层循环，跳转后 `waitForTimeout` 再作答 |
| 点击后 hidden 没变 | 点到外层容器或选项未渲染；改点 `span.num_option/[class*=choice]`，先等 `.answerBg` 出现 |
| 多选越点越少 | 重复点击取消；改用 `answers<qid>` 差量同步 |
| 填空写入后被清空 | 只改了隐藏 textarea；用 iframe `execCommand('insertText')` + 同步 textarea + blur |
| 答题卡一直不 active | 当前题未切走/保存回调未完成；切到相邻题再回读；仍异常则刷新（已自动保存的答案会回显） |
| 整卷预览保存按钮不可点 | `.saveButtonClass` 被隐藏属正常；回单题模式切题保存 |
| 跳登录页 / 会话失效 | 请用户手动登录，不代填、不绕过验证码 |
| 人脸/监考/切屏限制 | 立即停止并告知用户，不做绕过 |
| 交卷后仍停在确认框 | 读取弹窗文本，确认是否有未答题或二次确认；不要连续盲点"确定" |

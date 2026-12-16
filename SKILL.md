---
name: chaoxing-auto-study
description: >-
  超星学习通（chaoxing.com / mooc1.chaoxing.com）课程自动化学习助手。当用户要求"刷课/完成学习任务点/看完PPT/完成章节测验/章节测试/暂时保存/暂存答案/继续学习通课程/考试/测验/交卷/整卷预览/填空题"，或提到学习通、超星、泛雅、入党培训、网课章节任务点时使用。能力包括：自动打开学习通网页与课程、逐页滚动完成 PPT/文档任务点、提取并作答章节测验（单选/多选/判断）、暂时保存与刷新回显、按目录切换小节；以及正式考试/测验引擎（exam-ans）的单选/多选/UEditor 填空作答、答题卡切题自动保存、整卷预览校验与按用户指令交卷。默认按用户要求完成测验/考试（用户让提交就提交，不反复确认、不主动阻拦）；仅在用户明确只要求"保存/暂存"时不提交。不代填账号密码，不绕过验证码/人脸/监考等必须本人完成的环节。
---

# 超星学习通自动学习

通过内置浏览器（browserId 为 `bib`）操作学习通学生学习页。页面 JS 经 `tab.evaluate` 以字符串形式执行；外层 REPL 禁止 `let/const/var`，用直接赋值。

> **每次使用本技能都必须先告知注意事项**：开始操作前，先按 [references/usage-notes.md](references/usage-notes.md) 向用户说明关键提醒（新会话首次给完整清单；同一会话后续每轮可精简为 2–4 条，但"登录/验证需本人、存疑答案会标注、提交不可逆且按指令执行"不得省略）。**默认用户使用本技能就是要完成测验/考试：用户要求提交/交卷时直接执行，不额外要求授权、不反复二次确认、不以"需要确认"为由阻拦**；只有用户明确说"先保存/暂存/不要提交"时才只保存。遇到验证码、人脸、监考等必须本人完成的环节，交给用户接管后继续，不破解、不伪造。

## 0. 首次启用：先打开学习通网页（强制第一步）

每次会话首次触发本技能时，先确保有可用的学习通标签，再做其他事：

1. `await gcu.listTabs({browserId:'bib'})` 查找标题含"学习通/学生学习/超星"或 URL 含 `chaoxing.com` 的标签。
2. 没有则 `tab = await gcu.createBrowserTab('bib', 'https://www.chaoxing.com/')`；若用户给了课程链接，直接打开该链接。
3. 检查登录态：页面出现登录框/跳转 passport 时，**暂停并请用户手动登录**（可用 `interaction.request_action` 请用户接管），不要尝试代填账号密码或绕过验证码。
4. 登录后进入目标课程的"章节/学习"页（URL 形如 `/mycourse/studentstudy?chapterId=...&courseId=...&clazzid=...&cpi=...`）。
5. 后续所有 `tab` 绑定、索引、iframe 引用都以当前标签为准；导航/刷新后索引失效，必须重新 `getState()`。

> "首次启用"指本会话第一次使用本技能。若已存在登录中的学习通标签，直接复用，不重复打开。

## 1. 执行边界（按用户指令，不主动阻拦）

- **默认按用户指令完成测验/考试**：用户说"完成/做完/提交/交卷"就直接作答、保存并提交，不反复要求二次确认或额外授权；仅当用户明确要求"只保存/暂存/先别提交"时才不点击提交。提交前自动检查空缺与未答警告（能补答先补答），这是防误交，不是阻拦。
- 交卷通常不可撤回；若用户主动问起后果，一句话说明即可，不因此拒绝其已明确下达的提交指令。
- 不破解、不解析、不下载混淆字体文件；题干乱码时用**视觉识别**（见第 5 节）。
- 登录、验证码、人脸识别、监考/切屏、视频防作弊、学习时长上限等必须本人或平台策略介入的环节，不破解、不伪造、不绕过；请用户本人完成后继续其余任务，而不是直接放弃整个任务。
- 答案优先依据教材、法规、官方文件等权威来源；推断题、存疑题在最终汇报中明确标注并给出备选，提示用户复核。
- 不删除、不移动用户文件；临时截图/导出文件用完即清。

## 2. 页面结构（三层 iframe）

```
主文档
└── iframe#iframe                         知识卡片 cards（/knowledge/cards）
    ├── iframe.ans-attach-online          PPT/文档（/ananas/modules/pdf）
    │   └── iframe[src*="screen/file"]    真正的 PDF 滚动容器
    └── iframe[src*="/modules/work/"]     测验外壳
        └── iframe[src*="/mooc-ans/api/work"]  题目本体
```

- 课程参数从当前 URL 自动解析：`courseId / clazzid / cpi / chapterId`；不要硬编码。
- PPT 完成标记在外层 `.ans-attach-ct`：完成后类名含 `ans-job-finished`。视频外层为 `.ans-attach-ct.videoContainer`，内层 iframe 类含 `ans-insertvideo-online`（src 多为 `/ananas/modules/video/`）；PPT/文档为 `/ananas/modules/pdf/`。
- 新版章节目录（2026 实测）：`#coursetree .cells`（章）/ `.ncells`（小节），当前小节为 `<h4 id="cur<knowledgeId>" class="currents">`；旧版 `.posCatalog_level` 仍可能出现，按页面实际探测。
- 章节测验（work 引擎）题目在 iframe 内，容器 `.singleQuesId`、`data` 为 qid，答案写入隐藏域 `#answer<qid>`。
- **考试/测验引擎（exam-ans）题目在顶层文档**，答案域为 `answer<qid>`（单选）/`answers<qid>`（多选），填空为 UEditor；保存与交卷机制不同，见第 7 节。
- 详细选择器、目录结构、保存接口见 [references/page-structure.md](references/page-structure.md)。

## 3. 标准执行流程

1. **定位小节**：用左侧目录（AX `find/click` 或 DOM）进入目标小节；记录 `chapterId`。
2. **盘点任务点**：遍历 `iframe#iframe` 内所有 `.ans-attach-ct`，区分 PPT（含 `iframe.ans-attach-online`）与测验（含 `/modules/work/`），读取每个任务点的完成图标 `title`（"任务点未完成"等）。
3. **PPT/文档**：按第 4 节滚动完成，逐个确认 `ans-job-finished`。
4. **测验/考试**：章节测验（work）按第 5 节提取题目 → 视觉识别乱码 → 核实答案 → 写入并校验；考试引擎（exam-ans）按第 7 节逐题作答、切题自动保存；保存或提交均按用户指令执行。
5. **保存**：章节测验按第 6 节真实点击"暂时保存"，等待刷新，重新读取全部 `#answer<qid>` 确认回显；考试引擎切题即自动保存，按答题卡 `active` 与回读确认（第 7 节）。
6. **切换下一小节**：目录点击或"下一节"；每进入新小节重复 2–5。
7. **汇报**：列出每节 PPT/测验完成情况、保存状态、未提交声明、推断题清单。

## 4. PPT / 文档任务点

进入小节并等待 `iframe.ans-attach-online` 加载（必要时再等 3–5 秒让 `screen/file` 渲染）。在最内层 `screen/file` iframe 的 `scrollingElement` 上分步滚动：

- 按页数分 10–16 步，每步 `scrollTop = max * i/steps`，派发 `scroll` 事件，停留 700–900ms。
- 到底后再等约 2 秒，校验**外层** `.ans-attach-ct` 类名含 `ans-job-finished`。
- 若滚动后仍未完成：逐页停留更久（每页约 1s）、确认是否有"下一页/翻页"按钮需点击、或存在视频/音频任务点（本技能不处理视频倍速）。

可直接复用的浏览器端脚本：[scripts/scroll-ppt.js](scripts/scroll-ppt.js)。

## 5. 章节测验答题

### 5.1 提取题目

在题目 iframe（`/mooc-ans/api/work`）内遍历 `.singleQuesId`，收集：题号、qid、题型（题干中【单选题】/【多选题】/【判断题】）、题干、各选项字母与文本、当前隐藏值。脚本：[scripts/extract-quiz.js](scripts/extract-quiz.js)。

### 5.2 乱码视觉识别（不解码字体）

题干/选项被 `font-cxsecret` 混淆时，在题目 iframe 内用 canvas 以页面字体渲染成 PNG，再用读图能力识别：

```js
await qd.defaultView.document.fonts.ready;
ctx.font = '21px font-cxsecret, "Source Han Sans CN", sans-serif';
// 逐行 fillText，canvas.toDataURL('image/png') 落盘后 Read 图片
```

一次渲染多题（建议每张图 ≤ 25 题，避免过长被压缩）。这是"读屏"，不是字体解码；不要解析 cmap、不要做位图匹配。

### 5.3 答案核实

- 优先依据党章、宪法、法律法规、官方文件（gov.cn / 12371.cn / 人民网 / 新华网等）原文；联网检索核对。
- 多选题注意"错误项"（如"获取私利/惩罚机制/只能书面"等绝对化表述通常为干扰项）。
- 判断题常见陷阱：把"前提/保证"互换、把"质量/数量"互换、把"全体党员/干部特有"互换、把"必须/可以"互换、把"入党时/入党后"互换。
- 找不到官方原文的题目标记为"推断"，最终汇报给用户复核，不假装确定。

### 5.4 写入答案（关键机制）

- **单选**：点击目标 `li`；隐藏值为字母。
- **判断**：选项 `num_option` 的 `data` 为 `true/false`（A 对=true，B 错=false），隐藏值存 `true/false`。
- **多选**：字母在 `li` 的 `aria-label` 开头（`data` 常为空）；隐藏值按**点击顺序**拼接（如 `ABC`），重复点击已选项会取消。因此多选必须：先把所有 `aria-checked="true"` 的 `li` 点掉清空，再按 A→D 顺序点击目标。
- 写入后逐题读 `#answer<qid>`，判断题把 `true/false` 归一化为 `A/B` 比对，统计 `badCount`，必须为 0 才进入保存。

批量执行器（传入 `{题号: 'ABC'}` 映射）：[scripts/answer-quiz.js](scripts/answer-quiz.js)。

## 6. 暂时保存（不要提交）

1. 滚动到测验底部，`btn.scrollIntoView({block:'center'})`。
2. 重新 `getState()`，用文本"暂时保存"取最新 AX 索引（索引随滚动/刷新变化，禁止复用旧值）。
3. `tab.click(索引)` 真实点击。**不要**用合成 `.click()`/`dispatchEvent`/`eval('noSubmit()')`——`noSubmit` 在 jQuery ready 闭包内，外部调用不到，合成事件不会发保存请求。
4. 成功后约 1 秒页面自动 reload（题数可能短暂变化）；等待加载完成。
5. 重新提取全部隐藏值，与答案映射逐一比对，确认刷新后仍在（持久化成功）。
6. 若出现"保存成功"toast/alert 即成功；若提示未答完/网络错误，按提示补答后重试。

保存脚本与校验：[scripts/save-quiz.js](scripts/save-quiz.js)。

> 测验只暂存未提交时，外层任务点图标仍可能显示"任务点未完成"，这是正常的；以刷新后答案回显为准，不要因此重复作答或误点提交。

## 7. 正式考试 / 测验（exam-ans 引擎）

URL 含 `/exam-ans/exam/test/reVersionTestStartNew`、`/exam-ans/mooc2/exam/preview`、`/exam-ans/exam/test/look` 时，是**考试引擎**（页面标题可能叫"考试"，用户澄清它是测验也适用）。它与第 5、6 节的章节测验（work 引擎）不是同一套：题目在**顶层文档**、单选答案域 `answer<qid>`、多选 `answers<qid>`（复数）、填空是 **UEditor 富文本**、选择/切题自动保存、右侧答题卡、单题模式切题是整页导航。

完整 DOM、脚本、故障表与交卷细节见 [references/exam-workflow.md](references/exam-workflow.md)。核心要点：

1. **先提取**：`exam-extract.js` 的 `__cxExamExtract()` 读题（整卷预览页可读全部；单题模式通常只有当前题），`__cxExamCard()` 看答题卡。
2. **外层循环作答，禁止在一个 evaluate 内跨整页导航**：每题"点答题卡/下一题 → `waitForTimeout(3500~4500)` → 新页面 `__cxExamAnswerCurrent()`"。导航会销毁 JS 上下文，否则报 `invalid_script_result`。
3. **单选**点 `span.num_option` / `span[class*="choice"]`（选中态加 `check_answer`）；**多选**按 `answers<qid>` 当前值做差量点击（重复点会取消）；**填空**用编辑 iframe 的 `execCommand('insertText')` 写入并同步隐藏 textarea，不能只改 textarea（会被 UEditor 覆盖清空）。
4. **保存判据**：切走该题后答题卡对应 `li` 出现 `active`；当前题只有 `current` 不代表未保存。整卷预览页的"保存"按钮（`.saveButtonClass`）常被隐藏，预览页适合一次性读题/提交前校验，不保证批量写入已持久化。
5. **提交按指令执行**：用户要求"提交/交卷"时，先做完整性检查（无空缺、答题卡无未答；若弹窗提示"还有 X 题未作答"，先告知并尽量补答，仍要提交则按用户指令），随后在预览页点"交卷"→ 读弹窗 → 点"确定"，等待跳转 `look` 页出现"交卷成功"；不再额外要求授权或反复确认。用户只要求"保存/暂存"时不交卷。
6. 答案存疑（同源题库无标准答案、教材口径分歧）必须在汇报中标注备选，提交前请用户复核；考试倒计时、监考/人脸/切屏限制出现时立即停止并告知用户。

脚本：[scripts/exam-extract.js](scripts/exam-extract.js)、[scripts/exam-answer.js](scripts/exam-answer.js)。

## 8. 章节导航

- 左侧目录在**主文档**（不在 `iframe#iframe`）。新版（2026 实测）章节点为 `#coursetree .cells`、小节为 `.ncells`，当前小节标题为 `<h4 id="cur<knowledgeId>" class="currents">`；旧版为 `.posCatalog_level`（折叠时 `display:none` → `block`）。按页面实际版本探测，不要只认一种类名。
- 优先用 AX `tab.find('小节标题')` + `tab.click(索引)`；DOM `el.click()` 在元素位于视口边缘时可能不跳转，需先 `scrollIntoView`。
- 每次导航/刷新后 AX 索引失效，重新 `getState()`。
- 也可用"下一节"按钮（在 cards 文档内），但它可能在 iframe 或结构变化时找不到；目录点击更稳。

## 9. 故障恢复

- **标签丢失/会话失效**：`listTabs` 重新绑定；登录失效请用户接管，不代填凭据。
- **STALE_ELEMENT / 索引失效**：重新 `getState()` 取新索引，不重试旧索引。
- **点击无反应**：先 `scrollIntoView`，再用 AX 真实点击；仍无效则刷新页面（答案已暂存时刷新不丢；未保存时需重新作答）。
- **截图超时/CDP 不支持**：改用 canvas 局部渲染或 AX 树读取，不反复重试截图。
- **EXECUTION_UNCERTAIN / 资源隔离**：停止对该标签的写入与点击，按 browser-operator 技能的恢复流程处理，不盲目重放提交类操作。
- **视频任务点/时长上限/人脸验证**：停止并告知用户，本技能不做绕过。
- **考试页 `invalid_script_result` / 页面上下文销毁**：在一个 evaluate 内跨整页导航所致；改为外层循环，点答题卡/下一题后 `waitForTimeout` 再在新页面作答（第 7 节）。
- **考试填空写入后被清空**：只改了隐藏 textarea；改用 UEditor 编辑 iframe 的 `execCommand('insertText')` 并同步 textarea、派发 input/change/blur（第 7 节）。
- **考试多选越点越少**：重复点击会取消；按 `answers<qid>` 当前值做差量同步，缺啥点啥、多余的点掉。

## 10. 资源索引

- [references/usage-notes.md](references/usage-notes.md)：**每次使用先告知用户的注意事项汇总**（登录/风控、答案核实、保存与跨导航、提交口径、文件边界）。
- [references/page-structure.md](references/page-structure.md)：iframe 层级、目录 DOM、保存接口与字段、常见选择器。
- [references/quiz-workflow.md](references/quiz-workflow.md)：题型判定、乱码渲染、多选顺序、答案核实清单与汇报模板。
- [references/exam-workflow.md](references/exam-workflow.md)：exam-ans 考试引擎 DOM、单选/多选/UEditor 填空、答题卡与切题保存、整卷预览、按指令交卷、外层循环与故障表。
- [scripts/scroll-ppt.js](scripts/scroll-ppt.js)：PPT 逐页滚动模板。
- [scripts/extract-quiz.js](scripts/extract-quiz.js)：章节测验（work）提取题目结构。
- [scripts/answer-quiz.js](scripts/answer-quiz.js)：章节测验按答案映射批量作答并校验。
- [scripts/save-quiz.js](scripts/save-quiz.js)：章节测验定位/点击保存与刷新回显校验。
- [scripts/exam-extract.js](scripts/exam-extract.js)：考试/整卷题目、填空与答题卡状态提取。
- [scripts/exam-answer.js](scripts/exam-answer.js)：考试当前题作答（单选/多选差量/填空）、答题卡跳转、整卷预览与交卷确认。

执行浏览器操作前，先按 browser-operator 技能要求读取其 SKILL.md；本技能只提供学习通业务流程，浏览器底层 API 以该技能为准。

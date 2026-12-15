---
name: chaoxing-auto-study
description: >-
  超星学习通（chaoxing.com / mooc1.chaoxing.com）课程自动化学习助手。当用户要求"刷课/完成学习任务点/看完PPT/完成章节测验/章节测试/暂时保存/暂存答案/继续学习通课程"，或提到学习通、超星、泛雅、入党培训、网课章节任务点时使用。能力包括：自动打开学习通网页与课程、逐页滚动完成 PPT/文档任务点、提取并作答章节测验（单选/多选/判断）、只"暂时保存"不提交、刷新校验答案回显、按目录切换小节。不适用于：视频倍速刷课、代考、绕过验证码/人脸/风控、自动提交试卷（除非用户当次明确授权提交）。
---

# 超星学习通自动学习

通过内置浏览器（browserId 为 `bib`）操作学习通学生学习页。页面 JS 经 `tab.evaluate` 以字符串形式执行；外层 REPL 禁止 `let/const/var`，用直接赋值。

## 0. 首次启用：先打开学习通网页（强制第一步）

每次会话首次触发本技能时，先确保有可用的学习通标签，再做其他事：

1. `await gcu.listTabs({browserId:'bib'})` 查找标题含"学习通/学生学习/超星"或 URL 含 `chaoxing.com` 的标签。
2. 没有则 `tab = await gcu.createBrowserTab('bib', 'https://www.chaoxing.com/')`；若用户给了课程链接，直接打开该链接。
3. 检查登录态：页面出现登录框/跳转 passport 时，**暂停并请用户手动登录**（可用 `interaction.request_action` 请用户接管），不要尝试代填账号密码或绕过验证码。
4. 登录后进入目标课程的"章节/学习"页（URL 形如 `/mycourse/studentstudy?chapterId=...&courseId=...&clazzid=...&cpi=...`）。
5. 后续所有 `tab` 绑定、索引、iframe 引用都以当前标签为准；导航/刷新后索引失效，必须重新 `getState()`。

> "首次启用"指本会话第一次使用本技能。若已存在登录中的学习通标签，直接复用，不重复打开。

## 1. 安全边界（必须遵守）

- **默认只"暂时保存"，绝不点击"提交"**。只有用户当次明确说"提交/交卷/确认提交"才允许提交，且提交前再次向用户确认答案与提交后果。
- 不破解、不解析、不下载混淆字体文件；题干乱码时用**视觉识别**（见第 5 节）。
- 不绕过验证码、人脸识别、视频防作弊、学习时长上限等风控；遇到这类拦截如实告知用户并暂停。
- 答案需基于权威来源（党章、法规、官方文件、教材原文）核实；推断题要在最终汇报中明确标注，提示用户提交前复核。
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
- PPT 完成标记在外层 `.ans-attach-ct`：完成后类名含 `ans-job-finished`。
- 题目容器 `.singleQuesId`，`data` 为 qid；答案写入隐藏域 `#answer<qid>`。
- 详细选择器、目录结构、保存接口见 [references/page-structure.md](references/page-structure.md)。

## 3. 标准执行流程

1. **定位小节**：用左侧目录（AX `find/click` 或 DOM）进入目标小节；记录 `chapterId`。
2. **盘点任务点**：遍历 `iframe#iframe` 内所有 `.ans-attach-ct`，区分 PPT（含 `iframe.ans-attach-online`）与测验（含 `/modules/work/`），读取每个任务点的完成图标 `title`（"任务点未完成"等）。
3. **PPT/文档**：按第 4 节滚动完成，逐个确认 `ans-job-finished`。
4. **测验**：按第 5 节提取题目 → 视觉识别乱码 → 核实答案 → 写入并校验。
5. **暂时保存**：按第 6 节真实点击"暂时保存"，等待刷新，重新读取全部 `#answer<qid>` 确认回显。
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

## 7. 章节导航

- 左侧目录在**主文档**（不在 `iframe#iframe`）。折叠的父章节：展开其 `.posCatalog_level`（`display:none` → `block`），小节节点 id 形如 `cur<knowledgeId>`。
- 优先用 AX `tab.find('小节标题')` + `tab.click(索引)`；DOM `el.click()` 在元素位于视口边缘时可能不跳转，需先 `scrollIntoView`。
- 每次导航/刷新后 AX 索引失效，重新 `getState()`。
- 也可用"下一节"按钮（在 cards 文档内），但它可能在 iframe 或结构变化时找不到；目录点击更稳。

## 8. 故障恢复

- **标签丢失/会话失效**：`listTabs` 重新绑定；登录失效请用户接管，不代填凭据。
- **STALE_ELEMENT / 索引失效**：重新 `getState()` 取新索引，不重试旧索引。
- **点击无反应**：先 `scrollIntoView`，再用 AX 真实点击；仍无效则刷新页面（答案已暂存时刷新不丢；未保存时需重新作答）。
- **截图超时/CDP 不支持**：改用 canvas 局部渲染或 AX 树读取，不反复重试截图。
- **EXECUTION_UNCERTAIN / 资源隔离**：停止对该标签的写入与点击，按 browser-operator 技能的恢复流程处理，不盲目重放提交类操作。
- **视频任务点/时长上限/人脸验证**：停止并告知用户，本技能不做绕过。

## 9. 资源索引

- [references/page-structure.md](references/page-structure.md)：iframe 层级、目录 DOM、保存接口与字段、常见选择器。
- [references/quiz-workflow.md](references/quiz-workflow.md)：题型判定、乱码渲染、多选顺序、答案核实清单与汇报模板。
- [scripts/scroll-ppt.js](scripts/scroll-ppt.js)：PPT 逐页滚动模板。
- [scripts/extract-quiz.js](scripts/extract-quiz.js)：提取题目结构。
- [scripts/answer-quiz.js](scripts/answer-quiz.js)：按答案映射批量作答并校验。
- [scripts/save-quiz.js](scripts/save-quiz.js)：定位/点击保存与刷新回显校验。

执行浏览器操作前，先按 browser-operator 技能要求读取其 SKILL.md；本技能只提供学习通业务流程，浏览器底层 API 以该技能为准。

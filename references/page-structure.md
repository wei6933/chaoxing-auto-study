# 学习通页面结构与选择器

> 本文是 SKILL.md 第 2、4、6、7 节的展开。选择器以当前主流学生学习页为准；学习通会改版，若选择器失效，用 AX 树和 `document.querySelectorAll` 重新定位，不要硬套。

## 目录

1. URL 与课程参数
2. iframe 层级
3. 任务点盘点
4. PPT/文档滚动
5. 章节测验 DOM
6. 暂时保存机制
7. 左侧目录导航
8. 常见报错与恢复

## 1. URL 与课程参数

学生学习页：

```
https://mooc1.chaoxing.com/mycourse/studentstudy
  ?chapterId=<knowledgeId>
  &courseId=<courseId>
  &clazzid=<clazzId>
  &cpi=<cpi>
  &enc=<签名，可能绑定章节，优先用目录点击导航>
```

- `courseId / clazzid / cpi` 是课程级参数，整门课不变；`chapterId` 是当前小节 knowledgeId，切换小节时变化。
- 优先从 `location.href` 解析，不要在技能里写死任何课程 ID。
- 直接拼 URL 时 `enc` 可能校验失败；最稳的是在已登录页面内点左侧目录。

## 2. iframe 层级

```
主文档（学生学习页，左侧目录在这里）
└── iframe#iframe
      src=/knowledge/cards?clazzid=...&courseid=...&knowledgeid=<kid>
      │
      ├── 知识卡片 / 任务点容器
      │     .ans-attach-ct                 每个任务点外层（完成状态类名在此）
      │     ├── iframe.ans-attach-online   PPT/文档（/ananas/modules/pdf/...）
      │     │     └── iframe[src*="screen/file"]   PDF 实际渲染与滚动容器
      │     └── iframe[src*="/modules/work/"]      测验/作业外壳
      │           └── iframe[src*="/mooc-ans/api/work"]  题目本体
      └── 其他卡片（视频、讨论、章节测验入口等）
```

要点：

- `iframe#iframe` 是跨域还是同域取决于域名；同域时可直接 `contentDocument` 访问，跨域时必须用 browser-operator 的 frame 切换/在对应 frame 上下文执行。
- PPT 的"完成"类名加在**外层** `.ans-attach-ct`（`ans-job-finished`），不是内层 `screen/file` iframe。
- 测验外壳 `/modules/work/` 与题目 `/mooc-ans/api/work` 是两层，答案 DOM 在最内层。

## 3. 任务点盘点

在 `iframe#iframe` 的文档内：

```js
const cards = document.querySelector('iframe#iframe').contentDocument;
const tasks = [...cards.querySelectorAll('.ans-attach-ct')].map(ct => {
  const pdf = ct.querySelector('iframe.ans-attach-online');
  const work = ct.querySelector('iframe[src*="/modules/work/"]');
  const title = ct.querySelector('.ans-job-title, .ans-attach-title, [title]')?.innerText || '';
  const finished = ct.classList.contains('ans-job-finished');
  return {
    type: pdf ? 'ppt' : work ? 'quiz' : 'other',
    finished,
    title: title.trim(),
    hasPdf: !!pdf,
    hasWork: !!work
  };
});
```

- 图标 `title` 常见值："任务点已完成"/"任务点未完成"。
- 测验**只暂存未提交**时，外层通常仍显示未完成，属正常，不要据此重复作答。
- 一个小节可能有多个任务点（如 PPT + 测验），逐个处理。

## 4. PPT/文档滚动

在最内层 `screen/file` iframe：

```js
const fileFrame = pdfFrame.contentDocument.querySelector('iframe[src*="screen/file"]');
const scroller = fileFrame.contentDocument.scrollingElement; // 或 documentElement/body
const max = scroller.scrollHeight - scroller.clientHeight;
```

执行节奏（每页/每步停留，给懒加载与上报留时间）：

- 分 10–16 步；每步 `scroller.scrollTop = max * i/steps`，并 `scroller.dispatchEvent(new Event('scroll',{bubbles:true}))`。
- 每步等待 700–900ms；到底后再等约 2s。
- 校验外层：`ct.classList.contains('ans-job-finished')`。
- 若页数很多或有"下一页"按钮，可改为按页点击/翻页，每页停留约 1s，直到最后一页。
- 完成上报可能依赖滚动事件 + 停留时长；不要瞬间拉到底。

## 5. 章节测验 DOM

题目本体在 `/mooc-ans/api/work` iframe：

- 每题：`.singleQuesId`，`getAttribute('data')` 为 qid。
- 题干：`.Zy_TItle`（含题型标签与题干）。
- 选项：`li`；选项文本在 `a.after` / `.num_option`。
- 单选/判断点击 `li`；判断的 `num_option` 上 `data="true|false"`（A 对=true，B 错=false）。
- 多选：字母在 `li` 的 `aria-label` 开头（如 `"A. xxx"`），`num_option` 的 `data` 常为空。
- 隐藏答案域：`#answer<qid>`，值为字母串；判断题存 `true/false`。
- 已选状态：`li[aria-checked="true"]` 或 `li.selected`（以实际类名为准，先探测）。

题型判定：题干文本含【单选题】/【多选题】/【判断题】，或根据选项数量与 `num_option` 特征判断。

## 6. 暂时保存机制

- 保存按钮：`<a class="btnSave" onclick="noSubmit();">暂时保存</a>`（也可能是 `button`/`a` 文本"暂存"）。
- `noSubmit` 定义在 jQuery `ready` 闭包内，**外部 `window.noSubmit` 为 undefined**。因此：
  - 合成 `.click()`、`dispatchEvent(MouseEvent)`、`eval('noSubmit()')`、直接 XHR 调用都可能无效。
  - 可靠方式：`scrollIntoView` 后用 AX 真实点击（browser-operator 的 `tab.click(索引)`）。
- 点击后约 1s 页面 reload；等待加载，重新进入题目 iframe，读取 `#answer<qid>` 与映射比对。
- 保存请求通常是表单 POST（`/mooc-ans/api/work/save` 或类似），无需手动构造；真实点击会带上正确 token/签名。
- 提交按钮是另一个 `btnSubmit`/`submit`，**严禁误点**；保存与提交在 UI 上可能相邻，点击前核对 AX 文本。

## 7. 左侧目录导航

- 目录在**主文档**，不在 `iframe#iframe`。
- 章节折叠态：父级 `.posCatalog_level`（或 `.catalog_level`）`display:none`；先点父章节标题展开。
- 小节节点：`id="cur<knowledgeId>"`（当前小节）或 `id="<knowledgeId>"`；点击后主文档 URL 的 `chapterId` 变化，`iframe#iframe` 重新加载。
- DOM `el.click()` 在元素位于视口边缘/被遮挡时可能不跳转；优先：
  1. `el.scrollIntoView({block:'center'})`；
  2. 重新 `getState()` 取 AX 索引；
  3. `tab.click(索引)`。
- 每次导航、滚动、刷新后 AX 索引全部失效，必须重新 `getState()`。
- 也可在 cards 文档内找"下一节/下一页"按钮，但结构不稳定，目录点击优先。

## 8. 常见报错与恢复

| 现象 | 原因 | 处理 |
|---|---|---|
| `AhaBUA` / 点击无反应 | AX 索引过期或元素被遮挡 | 重新 getState、scrollIntoView 后再点 |
| 题目 iframe 为空 | 未加载完或跨域 | 等待、重新查询 frame、必要时刷新 |
| 保存后答案丢失 | 未真正触发保存/未等 reload | 用真实 AX 点击，等 reload 后回读；仍失败则重做并再存 |
| 多选越点越少 | 重复点击已选项会取消 | 先清空所有已选，再按 A→D 顺序点 |
| 截图超时/CDP 不支持 | 内置浏览器限制 | 用 canvas 局部渲染 + Read，或纯 AX 文本 |
| 登录态失效/跳登录 | cookie 过期 | 请用户手动登录，不代填 |
| 风控/人脸/验证码 | 平台安全策略 | 立即停止并告知用户，不绕过 |

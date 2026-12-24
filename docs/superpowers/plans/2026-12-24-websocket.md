# ApiKit WebSocket 实施计划

**目标**　在同一集合中创建、保存和重新打开 HTTP 与 WebSocket 请求，支持多标签独立连接、收发、调试及手动重连。

**架构**　Vue 3、PrimeVue 4 和 Pinia 共享集合与标签。请求类型决定编辑器。Tauri 2 通过命令和 Channel 连接 Rust、Tokio、tokio-tungstenite 与 rustls。持久化层只接收配置对象。

[设计说明](../specs/2026-12-24-websocket-design.md) · [交互原型](../../design/websocket.html)

## 创建入口

原型演示 WS 编辑器。协议选择按下表实施，补充此前原型缺少的分流步骤。

| 入口 | 操作结果 |
|---|---|
| New Request 主按钮、标签栏 +、空工作区按钮 | 直接创建临时 HTTP 请求 |
| New Request 右侧 ▾ | HTTP Request 或 WebSocket Request，创建对应临时请求 |
| Ctrl/Cmd + N | 保留 Create New 弹窗，加入 WebSocket Request，保留集合、环境和 Mock 等入口 |
| 集合或文件夹菜单 | Add HTTP Request / Add WebSocket Request，保留目标集合和文件夹 |
| 重新打开 | 读取持久化类型。HTTP 显示方法与 Send，WS 显示固定 WS 标识与 Connect |

创建后协议固定。URL 输入和环境变量替换均不更改类型。弹层支持键盘选择和 Esc，关闭后焦点返回触发按钮。

## 实施顺序

每项先新增或调整测试，单独运行确认能发现缺失行为，再实现、复测并独立评审。任务 1 定义公共接口，任务 2 和 3 均以此为基础，任务 4 联调，任务 5 验收。执行时可按 executing-plans 顺序完成，或按 subagent-driven-development 分项实施和审阅。

### 1. 请求类型与存储兼容

- [ ] 新建 test/websocket-model.test.ts。覆盖旧 HTTP 无 kind、WS 配置往返、未知类型拒绝、嵌套文件夹复制、临时请求首次保存 ID 不变。运行 npx vitest run test/websocket-model.test.ts。
- [ ] 在 src/types/models.ts 保留 HTTP Request，新增 WebSocketRequest，工作区使用 WorkspaceRequest 联合类型。RequestReference 同步区分协议。仅 HTTP 有 method，旧数据缺少 kind 按 HTTP 处理。WS 保存 url、params、headers、auth、timeoutMs、protocols、message、templates 和原有位置及时间信息。
- [ ] 在 src/utils/temporaryRequest.ts 增加 createTemporaryWebSocketRequest()，默认空地址、Text、10 秒超时。保留原 HTTP 工厂签名。新增 toRequestReference(request) 统一构造引用，调整 src/stores/requests.ts、collections.ts 和 src/services/storage 下的接口与实现。草稿及原生导入均先校验类型。
- [ ] 复测并运行 npm run typecheck。确认旧数据无批量改写，复制后模板独立且没有运行态。

### 2. 创建、展示和保存

- [ ] 在 e2e/websocket.e2e.ts 按入口表逐项测试。先运行 npx playwright test e2e/websocket.e2e.ts，确认能捕获缺失的协议选项。
- [ ] src/components/Toolbar.vue 使用 PrimeVue SplitButton，发出带 kind 的 new-request。CreateNewModal.vue 增加 WS 选项。src/App.vue 的 handleCreate、handleNewRequest 和工作区接口透传类型，Ctrl/Cmd + N 仍打开弹窗。
- [ ] CollectionsPanel.vue 的 handleAddRequest(kind) 传出 collection、folder、name 和 kind。在 MainContent.vue 将 createNewRequest(kind = 'http') 的无参点击显式写为 createNewRequest()，避免把 MouseEvent 当作类型。集合创建沿用已有存储和失败处理。
- [ ] MainContent.vue 与 src/composables/useWorkspaceTabs.ts 按 ID 加载后分流 HttpRequestWrapper.vue 和新增 WebSocketRequest.vue。加载中不先挂载 HTTP。WS 先支持地址、名称、保存及草稿恢复，未接入传输前禁用连接。ContentTabStrip.vue 与集合树显示 WS 徽标。
- [ ] 复跑新用例及 e2e/collections.e2e.ts、e2e/tabs.e2e.ts。确认新建、重命名、移动、复制及恢复打开的标签均保留协议。

### 3. 桌面连接层

- [ ] 在 src-tauri/src/websocket.rs 添加本地回声和主动推送测试，覆盖 401、超时、错误证书、取消握手、同地址双连接及关闭竞态。使用 cargo test --manifest-path src-tauri/Cargo.toml websocket。
- [ ] 在 src-tauri/Cargo.toml 加入 tokio-tungstenite、rustls 支持和 futures-util，更新锁文件。在 src-tauri/src/lib.rs 注册会话表和四个命令。下列为前后端约定。

```text
ws_connect(requestId, sessionId, options, onEvent) → 注册任务
ws_send(sessionId, messageId, text) → 接受排队或返回繁忙
ws_ack(sessionId, throughSeq) → 释放已入缓存批次额度
ws_close(sessionId) → 取消握手或开始关闭，可重复调用
事件 { requestId, sessionId, seq, type, payload }
type = opened | sent | received | failed | closed
```

- [ ] 每次连接使用新 sessionId。串行写入完成才发 sent，持续读取并处理 Ping、Close。failed 和 closed 互斥，终态移除会话。主动关闭最长等待 3 秒，窗口销毁时取消任务。验证证书与主机名，禁止自动重定向。仅返回脱敏握手信息。
- [ ] 单条上限 4 MiB，接收超限按 1009 关闭。未确认及待派发合计上限 1000 条或 8 MiB，超限断开并独立发送终态。复测停止确认、取消后立即重连及任务数归零。

### 4. 编辑器、消息和生命周期

- [ ] 新建 test/websocket-session.test.ts，以模拟通道验证旧事件隔离、模板加载不发送、非法 JSON 拦截、取消关页保持连接、临时回填不落盘。运行 npx vitest run test/websocket-session.test.ts。
- [ ] 新增 src/services/websocket/transport.ts 封装命令与事件校验，src/stores/websocket.ts 按 requestId 保存当前 sessionId、状态、计数和消息。断开、连接中、已连接、关闭中分别显示连接、取消、断开、禁用。重连追加分隔，不重放消息。
- [ ] WebSocketRequest.vue 复用变量补全、鉴权、请求头和 Ace。连接时校验 URL、保留头和鉴权冲突，固定普通变量，发送时重新解析动态变量。连接中锁定握手参数。切换环境提示重连。Text 原样发送，JSON 使用现有大整数安全处理。
- [ ] 新增 WebSocketMessages.vue，支持按方向筛选、搜索、跟随、展开、复制、回填、清空及二进制前 256 字节预览。按批入缓存后确认，虚拟列表最多保留 1000 条或 8 MiB，淘汰时提示。模板和原稿可保存，临时回填与时间线不进草稿、历史或 Console。
- [ ] 切换标签继续接收。仅确认关闭、删除或退出才释放连接。复测以上用例及双标签互不影响，重启保持断开。

### 5. 兼容与发布验收

- [ ] 为 src/services/import-export/ImportExportService.ts 增加混合集合往返测试。验证原生 JSON 保留 WS，Postman 导出提示跳过数量并允许取消。
- [ ] 检查 src/services/workflow、mcp、mock 与 cURL 入口，UI 和执行层均限制 HTTP 专属操作。验证 MCP 更新集合不会删掉 WS 引用。
- [ ] 运行 npm run typecheck、npm test、npm run test:e2e、cargo test --manifest-path src-tauri/Cargo.toml。浏览器模拟仅验证交互，另在桌面端连接本地测试服务验证握手、推送、关闭、过载和凭据脱敏。
- [ ] 更新 README.md、README.en.md、docs/guide、docs/en/guide 和 CHANGELOG.md。记录实际通过项和未验证平台。首版不加入 Socket.IO、自动重连、二进制发送或工作流执行。

## 实施记录

以上清单保留设计阶段的任务划分。实际实现和验证情况如下。

- 模型与存储沿用 Request 的公共字段和草稿流程。新增 kind 和 websocket 配置，集合树与现有引用使用 WS 作为显示标识。WS 不加入 HttpMethod。协议校验和 HTTP 执行入口分别拦截错误配置及跨协议调用。
- 创建入口按表实施。现有 HttpRequestWrapper 负责加载和保存，在请求加载后选择编辑器。关闭时选择保存会同步集合引用，保存失败保留未保存状态。
- 网络核心独立放在 src-tauri/ws-client，便于脱离窗口运行本地测试。src-tauri/src/websocket.rs 管理 Tauri 命令和任务。每个 Channel 只承载一个会话，按顺序回传 sent 和 received，使用批次最高序号确认。握手详情只列头名称和协商信息。
- 前端 Pinia store 管理命令和通道。校验、构造握手请求和消息缓存逻辑位于 src/services/websocket。临时回填和日志均保留在运行态。
- 已完成中英文说明、更新日志、类型检查、生产构建、文档构建、单元测试及浏览器测试。Rust 核心以本地 TCP 服务验证握手、双连接、推送、回声、Ping、关闭、401、取消与超时。Windows 目标完成 cargo check。Linux 缺少 WebKitGTK 开发库，未进行桌面端完整联调和真实 WSS 证书场景验证。

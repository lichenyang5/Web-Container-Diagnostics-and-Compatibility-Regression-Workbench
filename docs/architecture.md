# BridgeScope 架构

BridgeScope 是一个 local-first 的 Bridge 诊断工作台。首版由四层组成：

- `apps/workbench`：时间线、事件详情、场景入口和 JSON 报告回放。
- `apps/playground`：测试页面状态的纯派生模型，用于验证页面是否更新、资源是否释放。
- `packages/diagnostics-core`：请求状态、文档生命周期、事件关联与诊断规则。
- `packages/browser-adapter`：浏览器中的 Native 回调模拟器。以后由 HarmonyOS 适配层替换这一层。

核心不依赖 React 或浏览器 DOM。适配器只调用 `DiagnosticsRecorder` 的公开方法，因此接入 `MiniAppRuntime-Harmony` 时不需要让工作台依赖 Runtime 内部类。

## HarmonyOS 接入边界

Runtime 增加可选诊断出口，发出请求、响应、页面销毁和资源释放等原始信号。Harmony 适配层负责：

1. 将 Runtime 信号映射为统一事件类型。
2. 补齐 `sessionId`、`documentId`、`requestId` 与采集端时间。
3. 标记 `source: native`，并写入时钟校准信息。
4. 将事件流传给工作台，不暴露 Runtime 内部对象。

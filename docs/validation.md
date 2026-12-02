# 首版验收

运行 `npm test` 验证三个场景的正常/故障状态机。核心骨架的强制验收项是“页面关闭后的迟到回包”：

1. `request.started` 先发生。
2. `document.destroyed` 和 `resource.released` 在回包前发生。
3. 迟到回包产生 `response.received`，随后产生带 `stale-document` 原因的 `result.discarded`。
4. 全程不存在 `ui.updated`。
5. 诊断为 `STALE_DOCUMENT_RESULT`。
6. 导出的 JSON 通过 `isRunReport` 校验后可重新载入。

登录、Intent 和证书错误不属于浏览器模拟的等价验收范围，必须在真实平台环境分别验证。

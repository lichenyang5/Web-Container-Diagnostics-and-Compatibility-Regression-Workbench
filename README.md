# BridgeScope

一个 local-first 的跨端 Bridge 诊断工作台。首版可在浏览器模拟三类故障：页面关闭后的迟到回包、请求超时和重复回包。

```bash
npm install
npm run dev
npm test
npm run build
```

工程说明见 `docs/architecture.md`，事件格式见 `docs/event-protocol.md`，验收标准见 `docs/validation.md`。

# Gateway 文档页 Anthropic 协议支持 — 设计

> 关联：`docs/plan/litellm-unified-gateway.md` 文末「后续」一节（原计划为分组并列方案，本设计取而代之）。
> 状态：已与需求方逐段确认（2026-07-28）。

## 背景

LiteLLM 统一网关已上线（BYOK 透传，无状态）：`/v1/messages`（Anthropic）由 LiteLLM :4000 提供，
`/v1/chat/completions`（OpenAI）由 TokenHub :8080 提供。Gateway 文档页当前只有 OpenAI 内容，
且所有 curl 示例挂在 TokenHub baseURL 下——直接照原计划追加 Anthropic 组会生成
`http://localhost:8080/v1/messages` 这种 404 示例，因此需要协议维度的视角分离。

## 已确认的决策

1. **范围**：仅 Gateway 文档页，其他页面不动，沿用现有设计体系精细化。
2. **组织方式**：页面头部加协议 Tab（`OpenAI 兼容` / `Anthropic (Claude Code)`），整页视角随 Tab 切换。
3. **权限不变**：所有能看到 Gateway 页的角色（admin / team_leader / user）均可见两个 Tab，Anthropic 内容对所有角色一致。
4. **Base URL 取值**（2026-07-28 修订）：两个 Tab 共用同一个 Base URL（对外只暴露一个统一网关入口）。
   取值链路：后端 `GET /api/admin/overview` 的 `summary.public_base_url`
   （来自系统设置 → 基础设置中的 `public_base_url`，空则回退 `TOKENHUB_PUBLIC_BASE_URL`；
   overview 全角色可读，普通用户也能拿到）→ 前端回退 `NEXT_PUBLIC_API_BASE_URL`。
   经 `apiGatewayBaseURL()` 统一补 `/v1` 后缀，
   **Anthropic Base URL 同样到 `/v1`**（Anthropic SDK 以绝对路径拼接 `/v1/messages`，含 `/v1` 的 base 不会重复）。
   Anthropic curl 示例为 `{baseURL}/messages`。文案中不出现 LiteLLM，统一称"网关/Base URL"。
5. **YAGNI**：不加 Anthropic SDK 示例（Claude Code + curl 足够）；管理员 bundle 不加 Anthropic 管理 API（与协议无关）。

## 信息架构

协议切换器置于页面头部标题区（标题左、协议切换器中、语言切换器右，窄屏折行）。

**OpenAI Tab**：现有内容原样。

**Anthropic Tab**（三语）：

```
Start Here
  ├─ Quick Start (GUIDE)     — Claude Code 配置：ANTHROPIC_BASE_URL + ANTHROPIC_API_KEY
  └─ Authentication (AUTH)   — x-api-key + anthropic-version: 2023-06-01 头说明表
Anthropic API Reference
  ├─ POST /v1/messages       — 参数表 + 响应表 + 非流式 curl
  └─ Streaming (DOC)         — SSE 事件序列 + 流式 curl
```

SSE 事件序列：`message_start → content_block_delta* → message_delta → message_stop`。

**Quick Cards 随 Tab 切换**：

| 卡片 | OpenAI Tab | Anthropic Tab |
|------|-----------|---------------|
| Base URL | `http://localhost:8080/v1` | `http://localhost:4000`（无 /v1 后缀） |
| Authorization | `Bearer sk-xxx...` | `x-api-key: sk-xxx...` |
| Sample model | 不变 | 不变 |
| 第 4 张 | 当前配置统计 | Claude Code 配置提示（2 个环境变量） |

## 视觉与组件

- 切换器复用 `.api-doc-language-switcher` 胶囊按钮组模式；Anthropic 侧加品牌色点（新增单一 CSS 变量 `--anthropic`，橙棕色）。
- 端点文档卡、参数表、响应表、代码块全部复用现有组件，零新组件。
- CSS 微调：代码块行高、`details` 网格 value 等宽字体、SSE 事件等宽强调。

## 数据流

`GatewayDocStats` 扩展（gateway-view.tsx 统一生成，三语消费）：

```typescript
anthropicBaseURL: string;      // NEXT_PUBLIC_LITELLM_BASE_URL ?? "http://localhost:4000"
xApiKeyAuthHeader: string;     // "x-api-key: sk-xxx...yyy"
anthropicVersion: string;      // "2023-06-01"
anthropicCurl: string;         // 非流式 /v1/messages curl
anthropicStreamCurl: string;   // 流式 curl
```

新增 `gateway-anthropic-en/zh/ja.tsx`（`gatewayAnthropicDocs({language, ...stats})` 分发），
不改动现有 OpenAI bundle 文件。Tab 状态 `useState<"openai" | "anthropic">`，
切换时 `activeDocID` 重置为该协议 `defaultDocID`。

## 配置同步

~~NEXT_PUBLIC_LITELLM_BASE_URL~~（2026-07-28 修订后废弃）：Base URL 统一来自
`public_base_url` 系统设置（回退 `NEXT_PUBLIC_API_BASE_URL`），无需新增环境变量。
开发环境如需让 Anthropic 示例指向本机网关端口，在 系统设置 → 基础设置 中将
`公开 Base URL` 改为 `http://localhost:4000` 即可。

## 验收

- `npm run typecheck`、`npm run build` 通过。
- 浏览器实测：双 Tab 切换、三语文案、Quick Cards 复制、curl 示例中地址/认证头正确（Anthropic 指向 :4000，x-api-key）。
- `git diff --check` 通过。

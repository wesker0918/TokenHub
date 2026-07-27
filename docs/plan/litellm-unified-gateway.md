# LiteLLM 统一模型网关 — 设计方案

## Context

TokenHub 已接入 OpenAI 兼容的 Qwen 模型。用户需要用 Claude Code 调用，但 Claude Code 只会说 Anthropic Messages API。

之前的两个方向：
1. **TokenHub 内置** `/v1/messages` 端点（~370 行 Go，做 Anthropic↔OpenAI 转换）
2. **LiteLLM 旁挂**（零开发，但有多服务配置同步问题）

最终选择 **LiteLLM 作为统一模型网关**，接管全部模型流量。TokenHub 后端专注管理面。

## 架构

```
                  ┌─────────────────────────────────────┐
                  │           LiteLLM :4000              │
                  │   (协议转换 + 统一模型入口)            │
                  │                                      │
OpenAI SDK ───────┤   /v1/chat/completions ──────────────┤
Claude Code ──────┤   /v1/messages (Anthropic→OpenAI) ──┤
(未来)Gemini SDK ─┤   /v1beta/models/... (Gemini→OpenAI) │
                  └──────────────┬──────────────────────┘
                                 │ 全部转 OpenAI 格式
                                 ▼
                  ┌─────────────────────────────────────┐
                  │        TokenHub :8080                │
                  │  /v1/chat/completions (模型路由)      │
                  │  /api/admin/*        (管理后台)       │
                  └─────────────────────────────────────┘
```

- **LiteLLM :4000** — 统一模型入口，负责多协议转换（Anthropic/OpenAI/Gemini→OpenAI）
- **TokenHub :8080** — 模型路由、计费、权限、管理后台

## LiteLLM 配置

核心是 `*` 通配符 Catch-All + BYOK（客户端自带 Key），所有模型自动转发到 TokenHub，鉴权透传：

```yaml
# deploy/litellm_config.yaml
general_settings:
  master_key: ${LITELLM_MASTER_KEY}
  forward_client_headers_to_llm_api: true
  forward_llm_provider_auth_headers: true   # 转发客户端 x-api-key 到 TokenHub

model_list:
  - model_name: "*"
    litellm_params:
      model: openai/*
      api_base: http://tokenhub:8080/v1
      # 不配 api_key，使用客户端的 key（BYOK）
```

**零同步**：TokenHub 新增任何模型/路由，LiteLLM 自动放行，无需改配置。

**鉴权链路**：
```
Claude Code → x-api-key: <tokenhub-key>
  → LiteLLM 转发 x-api-key 到 TokenHub（BYOK）
  → TokenHub authenticate() 读取 x-api-key header
  → ValidateAPIKey → 识别 Project → 配额/计费正常运作
```

## docker-compose 新增

项目目前没有 `docker-compose.yml`。创建 `deploy/docker-compose.yml`：

```yaml
# deploy/docker-compose.yml
services:
  tokenhub:
    build:
      context: ..
      dockerfile: backend/Dockerfile
    ports:
      - "8080:8080"
    env_file:
      - ../backend/.env
    volumes:
      - tokenhub_data:/app/data
    restart: unless-stopped

  litellm:
    image: ghcr.io/berriai/litellm:main-latest
    ports:
      - "${LITELLM_PORT:-4000}:4000"
    volumes:
      - ./litellm_config.yaml:/app/config.yaml
    environment:
      LITELLM_MASTER_KEY: ${LITELLM_MASTER_KEY}
    depends_on:
      - tokenhub
    restart: unless-stopped

volumes:
  tokenhub_data:
```

> 注意：LiteLLM 容器不需要 `TOKENHUB_API_KEY` 环境变量，因为使用 BYOK 模式，客户端自行提供 TokenHub Key，LiteLLM 只负责转发。

## 客户端配置

```bash
# OpenAI SDK
OPENAI_BASE_URL=http://litellm:4000/v1
OPENAI_API_KEY=<tokenhub-api-key>

# Claude Code
ANTHROPIC_BASE_URL=http://litellm:4000
ANTHROPIC_API_KEY=<tokenhub-api-key>
```

## 职责划分

| 层 | 负责 |
|----|------|
| **LiteLLM** | 协议转换（Anthropic↔OpenAI）、统一入口、流量限速 |
| **TokenHub** | 模型路由、API Key 认证、配额计费、权限管理、Admin UI |

## 改动清单

| 文件 | 改动 | 说明 |
|------|------|------|
| `deploy/docker-compose.yml` | **新建** | TokenHub + LiteLLM 双服务编排 |
| `deploy/litellm_config.yaml` | **新建** | LiteLLM catch-all 配置 |
| `deploy/.env.example` | **新建** | `LITELLM_MASTER_KEY`、`LITELLM_PORT` |
| `backend/internal/server/http.go` | **改 3 行** | `authenticate()` 增加读取 `x-api-key` header |

## TokenHub 代码改动（3 行）

`http.go` 的 `authenticate()` 函数，增加 `x-api-key` header 读取：

```go
func (s *Server) authenticate(r *http.Request) (Project, APIKey, error) {
    raw := strings.TrimPrefix(r.Header.Get("authorization"), "Bearer ")
    if raw == "" {
        raw = r.Header.Get("x-api-key")    // ← 新增
    }
    if raw == "" {
        return Project{}, APIKey{}, ErrInvalidAPIKey
    }
    return s.store.ValidateAPIKey(raw, s.clientIP(r))
}
```

现有 OpenAI 客户端（`Authorization: Bearer`）和 Claude Code 通过 LiteLLM 转发的 `x-api-key` 均能正确识别，**鉴权、计费、配额不受影响**。

## 验证方法

1. `docker compose up` 启动
2. curl 测试 LiteLLM 端口：
```bash
# OpenAI 格式直通
curl http://localhost:4000/v1/chat/completions \
  -H "Authorization: Bearer <key>" \
  -d '{"model":"qwen/qwen3.5-397b","messages":[{"role":"user","content":"hello"}]}'

# Anthropic 格式（Claude Code 模拟）
curl http://localhost:4000/v1/messages \
  -H "x-api-key: <key>" \
  -H "anthropic-version: 2023-06-01" \
  -d '{"model":"qwen/qwen3.5-397b","max_tokens":100,"messages":[{"role":"user","content":"hello"}]}'
```
3. Claude Code 配置指向 LiteLLM，验证对话

---

## 后续：Gateway 接口文档 Anthropic 兼容补充

### 现状

Gateway 页面（`/gateway`）的接口文档全部静态定义在前端代码中，当前只展示了 OpenAI 兼容端点（`/v1/chat/completions`、`/v1/models` 等）。

### 改动文件

| 文件 | 改动 | 说明 |
|------|------|------|
| `gateway-view.tsx` | +25 行 | `GatewayDocStats` 新增 Anthropic 字段，`gatewayDocBundle()` 生成动态数据 |
| `gateway-llm-en.tsx` | +120 行 | 新增 "Anthropic API Reference" 组（`/v1/messages` + Streaming SSE） |
| `gateway-llm-zh.tsx` | +120 行 | 同上，中文版 |
| `gateway-llm-ja.tsx` | +120 行 | 同上，日文版 |
| `gateway-docs-en.tsx` | +40 行 | API Reference 新增 Anthropic 说明，Concepts 表增加一行 |
| `gateway-docs-zh.tsx` | +40 行 | 同上，中文版 |
| `gateway-docs-ja.tsx` | +40 行 | 同上，日文版 |
| **合计** | **~505 行** | 纯前端，不动后端 |

### gateway-view.tsx 改动

`GatewayDocStats` 新增字段：
```typescript
xApiKeyAuthHeader: string;     // "x-api-key: YOUR_TOKENHUB_API_KEY"
anthropicVersion: string;      // "2023-06-01"
anthropicCurl: string;         // 非流式 /v1/messages curl
anthropicStreamCurl: string;   // 流式 /v1/messages curl
```

`gatewayDocBundle()` 中生成 Anthropic curl 示例：
```bash
# 非流式
curl -X POST "${baseURL}/messages" \
  -H "x-api-key: ${keyHint}" \
  -H "anthropic-version: 2023-06-01" \
  -H "Content-Type: application/json" \
  -d '{"model":"${sampleModel}","max_tokens":1024,"messages":[{"role":"user","content":"Hello"}]}'

# 流式
curl -N -X POST "${baseURL}/messages" \
  -H "x-api-key: ${keyHint}" \
  -H "anthropic-version: 2023-06-01" \
  -H "Content-Type: application/json" \
  -d '{"model":"${sampleModel}","max_tokens":1024,"messages":[{"role":"user","content":"Hello"}],"stream":true}'
```

Quick Cards 新增 `anthropicAuth` 认证方式卡片。

### gateway-llm-*.tsx 改动

在 LLM API Reference 组下方新增 "Anthropic API Reference" 组：

| id | method | path | 标题 |
|----|--------|------|------|
| `anthropic-messages` | POST | /v1/messages | Create Message (Anthropic) |
| `anthropic-streaming` | DOC | — | Streaming (Anthropic SSE) |

**Create Message 文档项包含：**
- 认证 header 说明：`x-api-key` + `anthropic-version: 2023-06-01`
- 请求参数表：model, max_tokens, messages, system, stream, temperature
- 响应字段表：id, type, role, content[], stop_reason, usage.{input_tokens, output_tokens}
- 非流式 curl 示例

**Streaming 文档项包含：**
- SSE 事件序列说明：message_start → content_block_delta* → message_delta → message_stop
- 流式 curl 示例

### gateway-docs-*.tsx 改动

- API Reference 组新增 `anthropic-api` item：说明 Anthropic 兼容端点可用，认证方式与 OpenAI 不同（`x-api-key` 替代 `Authorization: Bearer`）
- Core Concepts 表增加一行："Anthropic Compatibility / TokenHub proxies Anthropic Messages API through LiteLLM"

### 侧边导航效果

```
LLM API Reference
  GET  /v1/models
  GET  /v1/models/{model}
  POST /v1/chat/completions
  POST /v1/responses
  POST /v1/embeddings
──────────────────────────
Anthropic API Reference        ← 新增
  POST /v1/messages
  DOC Streaming (SSE)
```

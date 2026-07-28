# LiteLLM 统一模型网关 — 设计方案

> **实现状态（2026-07 回写）**：网关部分已按本文实施并验证通过，但与原计划有一处关键偏差——
> LiteLLM 原生机制在无 master_key 时会剥离客户端 Key 头，纯配置无法实现 BYOK，
> 因此新增了 15 行的 `deploy/litellm_byok.py` 自定义钩子。详见下文「LiteLLM 配置」。
> 文末「Gateway 接口文档 Anthropic 兼容补充」（前端 ~505 行）尚未实施。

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
                  │   (协议转换 + 统一模型入口，无状态)     │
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

- **LiteLLM :4000** — 统一模型入口，负责多协议转换（Anthropic/OpenAI/Gemini→OpenAI）。无 master_key、无数据库，纯无状态转换器
- **TokenHub :8080** — 模型路由、API Key 认证、配额计费、权限、管理后台

## LiteLLM 配置

核心是 `*` 通配符 Catch-All + BYOK（客户端自带 Key），所有模型自动转发到 TokenHub，鉴权透传：

```yaml
# deploy/litellm_config.yaml
general_settings:
  forward_client_headers_to_llm_api: true
  forward_llm_provider_auth_headers: true

litellm_settings:
  callbacks: litellm_byok.proxy_handler_instance

model_list:
  - model_name: "*"
    litellm_params:
      model: openai/*
      api_base: http://tokenhub-backend:8080/v1
      # 不配 api_key，使用客户端的 key（BYOK）
```

**零同步**：TokenHub 新增任何模型/路由，LiteLLM 自动放行，无需改配置。

**为何需要 `litellm_byok.py` 钩子**（与原计划的偏差）：

LiteLLM 源码的安全逻辑会在转发前"清洗"客户端请求头——`Authorization` 永不透传；
当请求只带 `x-api-key`（Claude Code 的典型行为）时，LiteLLM 将其判定为"客户端向代理证明身份的凭据"而主动剥离。
结果是上游 TokenHub 收不到任何有效 Key，一律 401。纯 YAML 配置无法绕过，因此新增
`deploy/litellm_byok.py`（15 行），在 pre-call 钩子中从原始请求头提取 `x-api-key`
或 `Authorization: Bearer`，显式设为发往上游的 `api_key`：

```python
# deploy/litellm_byok.py
from litellm.integrations.custom_logger import CustomLogger


class BYOKPassthrough(CustomLogger):
    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        secret_fields = data.get("secret_fields") or {}
        raw_headers = secret_fields.get("raw_headers") or {}
        api_key = raw_headers.get("x-api-key")
        if not api_key:
            authorization = raw_headers.get("authorization", "")
            if authorization.lower().startswith("bearer "):
                api_key = authorization[7:].strip()
        if api_key:
            data["api_key"] = api_key
        return data


proxy_handler_instance = BYOKPassthrough()
```

钩子只读取请求头、回写 `api_key` 一个字段，不改写请求体或响应。
LiteLLM 按配置文件相对路径加载该模块（配置在 `/app/config.yaml`，钩子挂载在 `/app/litellm_byok.py`），无需 `PYTHONPATH`。

**鉴权链路**：
```
Claude Code → x-api-key: <tokenhub-key>
  → LiteLLM byok 钩子提取 x-api-key 设为上游 api_key
  → TokenHub authenticate() 读取 Authorization: Bearer（或直连时的 x-api-key）
  → ValidateAPIKey → 识别 Project → 配额/计费正常运作
```

**安全注意**：无 master_key 时 LiteLLM 的管理端点（`/key/generate`、`/model/new`、UI）无鉴权，
4000 端口不得对公网暴露——compose 中已绑定 `127.0.0.1`。限速由 TokenHub 侧承担。

## docker-compose 新增

`deploy/docker-compose.yml`（litellm 服务节选）：

```yaml
  litellm:
    image: ghcr.io/berriai/litellm:main-latest
    container_name: tokenhub-litellm
    restart: unless-stopped
    ports:
      - "127.0.0.1:${LITELLM_PORT:-4000}:4000"
    volumes:
      - ./litellm_config.yaml:/app/config.yaml:ro
      - ./litellm_byok.py:/app/litellm_byok.py:ro
    depends_on:
      tokenhub-backend:
        condition: service_healthy
    networks:
      - tokenhub
```

> LiteLLM 容器不需要任何环境变量：无 master_key、无数据库、无静态 Key（BYOK）。

## 客户端配置

```bash
# OpenAI SDK
OPENAI_BASE_URL=http://localhost:4000/v1
OPENAI_API_KEY=<tokenhub-api-key>

# Claude Code
ANTHROPIC_BASE_URL=http://localhost:4000
ANTHROPIC_API_KEY=<tokenhub-api-key>
```

## 职责划分

| 层 | 负责 |
|----|------|
| **LiteLLM** | 协议转换（Anthropic↔OpenAI）、统一入口、BYOK 透传 |
| **TokenHub** | 模型路由、API Key 认证、配额计费、权限管理、限速、Admin UI |

## 改动清单（实际实施）

| 文件 | 改动 | 说明 |
|------|------|------|
| `deploy/litellm_byok.py` | **新建** | BYOK 透传 pre-call 钩子（15 行） |
| `deploy/litellm_config.yaml` | **新建** | catch-all + 透传 flags + 钩子注册，无 master_key/DB |
| `deploy/docker-compose.yml` | **新建** | TokenHub + LiteLLM 编排，litellm 端口绑 127.0.0.1 |
| `deploy/.env.example` | **新建** | 仅 `LITELLM_PORT`（无 `LITELLM_MASTER_KEY`） |
| `start.sh` | **改** | 本地 dev 生成同款 BYOK 配置，移除 Prisma/DB 初始化 |
| `backend/internal/server/http.go` | **改 3 行** | `authenticate()` 增加读取 `x-api-key` header |
| `.gitignore` | **改** | 补 `__pycache__/`、`*.pyc` |

## TokenHub 代码改动（已实施）

`http.go` 的 `authenticate()` 函数，增加 `x-api-key` header 读取：

```go
func (s *Server) authenticate(r *http.Request) (Project, APIKey, error) {
    raw := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("authorization"), "Bearer "))
    if raw == "" {
        raw = r.Header.Get("x-api-key")    // ← 新增
    }
    if raw == "" {
        return Project{}, APIKey{}, ErrInvalidAPIKey
    }
    return s.store.ValidateAPIKey(raw, s.clientIP(r))
}
```

现有 OpenAI 客户端（`Authorization: Bearer`）和 Claude Code 经 LiteLLM 透传的 Key 均能正确识别，**鉴权、计费、配额不受影响**。

## 验证方法（已实测通过）

1. `./start.sh`（开发）或 `docker compose up`（部署）启动
2. curl 测试 LiteLLM 端口：
```bash
# OpenAI 格式直通（仅 Bearer）
curl http://localhost:4000/v1/chat/completions \
  -H "Authorization: Bearer <key>" \
  -d '{"model":"qwen/qwen3.5-397b-a17b","messages":[{"role":"user","content":"hello"}]}'

# Anthropic 格式（仅 x-api-key，Claude Code 场景）
curl http://localhost:4000/v1/messages \
  -H "x-api-key: <key>" \
  -H "anthropic-version: 2023-06-01" \
  -d '{"model":"qwen/qwen3.5-397b-a17b","max_tokens":100,"messages":[{"role":"user","content":"hello"}]}'
```
3. 已验证：双协议非流式/流式均正常；无效 Key 由 TokenHub 返回 401（鉴权计费归属正确）
4. Claude Code 配置指向 LiteLLM，验证对话

---

## 后续：Gateway 接口文档 Anthropic 兼容补充（**已被取代**）

> 本节为早期的"分组并列"方案，其中的 curl 示例会指向 TokenHub baseURL（404）。
> 实际实施采用协议 Tab 切换方案，见 `docs/plan/gateway-anthropic-docs-design.md`。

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

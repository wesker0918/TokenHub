import { formatNumber } from "../domain/formatting";
import { type GatewayDocBundle, type GatewayDocStats } from "./gateway-view";

export function gatewayChineseAnthropicDocs(stats: GatewayDocStats): GatewayDocBundle {
  return {
    defaultDocID: "anthropic-quickstart",
    nav: {
      title: "文档导航",
      subtitle: "经 LiteLLM 网关的 Anthropic 兼容用法",
      searchPlaceholder: "搜索端点、参数或错误码",
      noResults: "没有匹配的文档",
    },
    eyebrow: "Anthropic API 文档",
    title: "用 Anthropic API 调用模型",
    description: "通过 LiteLLM 网关使用 Claude Code 或任何 Anthropic 兼容客户端。每个请求的认证、额度和计费仍由 TokenHub 负责。",
    languageLabel: "文档语言",
    protocolLabel: "API 协议",
    quickInfoLabel: "接口基础信息",
    quickCards: {
      baseURL: "Anthropic Base URL",
      authorization: "x-api-key",
      sampleModel: "示例模型",
      currentConfig: "Claude Code 配置",
      activeRoutes: "2 个环境变量",
      apiKeys: "ANTHROPIC_BASE_URL + ANTHROPIC_API_KEY",
    },
    groups: [
      {
        title: "开始",
        items: [
          {
            id: "anthropic-quickstart",
            group: "开始",
            badge: "GUIDE",
            title: "快速接入（Claude Code）",
            description: "把 Claude Code 指向 LiteLLM 网关。Anthropic Messages 请求会被转换为 OpenAI 格式，并由 TokenHub 使用项目 API Key 完成认证。",
            details: [
              { label: "Anthropic Base URL", value: stats.anthropicBaseURL },
              { label: "鉴权头", value: "x-api-key: <API Key>" },
              { label: "示例模型", value: stats.sampleModel },
              { label: "网关", value: "LiteLLM（仅协议转换）" },
            ],
            notesTitle: "调用顺序",
            notes: [
              "使用与 OpenAI 兼容端点相同的项目 API Key，认证、额度和计费都在 TokenHub。",
              "ANTHROPIC_BASE_URL 必须指向 LiteLLM 网关地址，而不是 TokenHub 地址。",
              "两种协议的模型 ID 完全一致，可在 TokenHub Base URL 上调 GET /v1/models 查询。",
              "调用失败时，复制响应中的 request_id 到 Request Logs 检索。",
            ],
            examplesTitle: "Claude Code 配置",
            examples: [
              {
                title: "环境变量",
                code: `export ANTHROPIC_BASE_URL=${stats.anthropicBaseURL}\nexport ANTHROPIC_API_KEY=YOUR_TOKENHUB_API_KEY`,
              },
              { title: "首个请求", code: stats.anthropicCurl },
            ],
          },
          {
            id: "anthropic-authentication",
            group: "开始",
            badge: "AUTH",
            title: "认证方式",
            description: "Anthropic API 使用 x-api-key 请求头认证，而非 Authorization: Bearer。使用的是同一个 TokenHub 项目 API Key。",
            table: {
              title: "必需请求头",
              columns: ["请求头", "必填", "取值"],
              rows: [
                ["x-api-key", "是", "YOUR_TOKENHUB_API_KEY"],
                ["anthropic-version", "是", stats.anthropicVersion],
                ["Content-Type", "POST 请求", "application/json"],
              ],
            },
            notesTitle: "权限检查",
            notes: [
              "Key 必须处于启用状态，且挂在启用的项目下。",
              "请求的模型必须对项目可见，且至少有一条启用路由。",
              "用量归因到 Key 所属项目，与 OpenAI 兼容端点完全一致。",
            ],
          },
        ],
      },
      {
        title: "Anthropic API 参考",
        items: [
          {
            id: "anthropic-messages",
            group: "Anthropic API 参考",
            method: "POST",
            path: "/v1/messages",
            title: "创建消息",
            description: "用 Anthropic Messages API 生成模型响应。LiteLLM 网关将请求转换为 OpenAI 格式后转发给 TokenHub。",
            params: {
              title: "请求参数",
              columns: ["字段", "类型", "必填", "说明"],
              rows: [
                ["model", "string", "是", `来自 /v1/models 的模型 ID，例如 ${stats.sampleModel}`],
                ["max_tokens", "integer", "是", "最大生成 token 数，Anthropic API 必填。"],
                ["messages", "array", "是", "user 或 assistant 角色的对话消息。"],
                ["system", "string", "否", "应用于对话的系统提示词。"],
                ["stream", "boolean", "否", "true 时返回 Anthropic SSE 流式响应。"],
                ["temperature", "number", "否", "采样温度。"],
              ],
            },
            table: {
              title: "响应字段",
              columns: ["字段", "说明"],
              rows: [
                ["id", "消息唯一 ID。"],
                ["type", "对象类型，固定为 message。"],
                ["role", "消息角色，固定为 assistant。"],
                ["content[]", "内容块，例如 type 为 text 的响应文本。"],
                ["stop_reason", "生成停止原因，如 end_turn 或 max_tokens。"],
                ["usage.input_tokens", "输入 token 数。"],
                ["usage.output_tokens", "输出 token 数。"],
              ],
            },
            examplesTitle: "示例",
            examples: [{ title: "非流式", code: stats.anthropicCurl }],
          },
          {
            id: "anthropic-streaming",
            group: "Anthropic API 参考",
            badge: "DOC",
            title: "流式响应（SSE）",
            description: "stream 为 true 时，/v1/messages 返回 Anthropic Server-Sent Events，而非单个 JSON 响应。",
            notesTitle: "事件序列",
            notes: [
              "message_start — 一次，携带消息骨架和 usage.input_tokens。",
              "content_block_start / content_block_delta — 一次或多次，delta 携带生成的文本。",
              "message_delta — 一次，携带 stop_reason 和 usage.output_tokens。",
              "message_stop — 最后一个事件，关闭流。",
            ],
            examplesTitle: "示例",
            examples: [{ title: "流式", code: stats.anthropicStreamCurl }],
          },
        ],
      },
      {
        title: "项目 Key",
        items: [
          {
            id: "anthropic-errors",
            group: "项目 Key",
            badge: "REF",
            title: "错误排查",
            description: "错误由 TokenHub 返回，格式与 OpenAI 兼容端点一致。",
            table: {
              title: "常见错误",
              columns: ["状态", "可能原因", "处理方式"],
              rows: [
                ["401", "API Key 缺失、格式错误、已禁用或已过期。", "检查 x-api-key 请求头和 Key 状态。"],
                ["403", "项目、Key 或模型权限不允许该请求。", "请联系团队负责人检查项目成员和模型权限。"],
                ["404/503", "没有可用的健康路由能提供该模型。", "请联系管理员启用路由或检查 Provider 健康状态。"],
                ["429", "触发项目额度、并发或 Provider 资源限制。", "等待额度重置或申请提升额度。"],
                ["500", "上游 Provider 或路由错误。", `在 Request Logs 中检索 request_id。当前可见日志样本：${formatNumber(stats.requestLogCount)} 条。`],
              ],
            },
          },
        ],
      },
    ],
  };
}

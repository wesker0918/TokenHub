import { formatNumber } from "../domain/formatting";
import { type AppLanguage } from "../i18n/runtime";
import { gatewayJapaneseAnthropicDocs } from "./gateway-anthropic-ja";
import { gatewayChineseAnthropicDocs } from "./gateway-anthropic-zh";
import { type GatewayDocBundle, type GatewayDocStats } from "./gateway-view";

export function gatewayAnthropicDocs({
  language,
  ...stats
}: GatewayDocStats & { language: AppLanguage }): GatewayDocBundle {
  if (language === "zh-CN") return gatewayChineseAnthropicDocs(stats);
  if (language === "ja") return gatewayJapaneseAnthropicDocs(stats);
  return gatewayEnglishAnthropicDocs(stats);
}

export function gatewayEnglishAnthropicDocs(stats: GatewayDocStats): GatewayDocBundle {
  return {
    defaultDocID: "anthropic-quickstart",
    nav: {
      title: "API Documentation",
      subtitle: "Anthropic-compatible usage via LiteLLM gateway",
      searchPlaceholder: "Search endpoints, parameters, or errors",
      noResults: "No matching API document",
    },
    eyebrow: "Anthropic API Docs",
    title: "Call Models with the Anthropic API",
    description: "Use Claude Code or any Anthropic-compatible client through the LiteLLM gateway. TokenHub keeps authentication, quota, and billing for every request.",
    languageLabel: "Documentation language",
    protocolLabel: "API protocol",
    quickInfoLabel: "API basics",
    quickCards: {
      baseURL: "Anthropic Base URL",
      authorization: "x-api-key",
      sampleModel: "Sample model",
      currentConfig: "Claude Code setup",
      activeRoutes: "2 environment variables",
      apiKeys: "ANTHROPIC_BASE_URL + ANTHROPIC_API_KEY",
    },
    groups: [
      {
        title: "Start Here",
        items: [
          {
            id: "anthropic-quickstart",
            group: "Start Here",
            badge: "GUIDE",
            title: "Quick Start (Claude Code)",
            description: "Point Claude Code at the LiteLLM gateway. Anthropic Messages requests are converted to OpenAI format and authenticated by TokenHub with your project API key.",
            details: [
              { label: "Anthropic Base URL", value: stats.anthropicBaseURL },
              { label: "Auth header", value: "x-api-key: <API Key>" },
              { label: "Sample model", value: stats.sampleModel },
              { label: "Gateway", value: "LiteLLM (protocol conversion only)" },
            ],
            notesTitle: "Call sequence",
            notes: [
              "Use the same project API key as the OpenAI-compatible endpoints. Authentication, quota, and billing stay in TokenHub.",
              "Set ANTHROPIC_BASE_URL to the LiteLLM gateway address, not the TokenHub address.",
              "Model IDs are identical on both protocols. Call GET /v1/models on the TokenHub Base URL to discover them.",
              "For failed calls, copy request_id from the response and search Request Logs.",
            ],
            examplesTitle: "Claude Code configuration",
            examples: [
              {
                title: "Environment variables",
                code: `export ANTHROPIC_BASE_URL=${stats.anthropicBaseURL}\nexport ANTHROPIC_API_KEY=YOUR_TOKENHUB_API_KEY`,
              },
              { title: "First request", code: stats.anthropicCurl },
            ],
          },
          {
            id: "anthropic-authentication",
            group: "Start Here",
            badge: "AUTH",
            title: "Authentication",
            description: "Anthropic API requests authenticate with the x-api-key header instead of Authorization: Bearer. The same TokenHub project API key is used.",
            table: {
              title: "Required headers",
              columns: ["Header", "Required", "Value"],
              rows: [
                ["x-api-key", "Yes", "YOUR_TOKENHUB_API_KEY"],
                ["anthropic-version", "Yes", stats.anthropicVersion],
                ["Content-Type", "POST requests", "application/json"],
              ],
            },
            notesTitle: "Permission checks",
            notes: [
              "The key must be active and attached to an active project.",
              "The requested model must be visible to the project and backed by at least one enabled route.",
              "Usage is attributed to the key's project, identical to the OpenAI-compatible endpoints.",
            ],
          },
        ],
      },
      {
        title: "Anthropic API Reference",
        items: [
          {
            id: "anthropic-messages",
            group: "Anthropic API Reference",
            method: "POST",
            path: "/v1/messages",
            title: "Create Message",
            description: "Generate a model response with the Anthropic Messages API. The LiteLLM gateway converts the request to OpenAI format and forwards it to TokenHub.",
            params: {
              title: "Request body",
              columns: ["Field", "Type", "Required", "Description"],
              rows: [
                ["model", "string", "Yes", `A model ID from /v1/models, for example ${stats.sampleModel}.`],
                ["max_tokens", "integer", "Yes", "Maximum generated tokens. Required by the Anthropic API."],
                ["messages", "array", "Yes", "Conversation messages with user or assistant roles."],
                ["system", "string", "No", "System prompt applied to the conversation."],
                ["stream", "boolean", "No", "When true, returns Anthropic Server-Sent Events."],
                ["temperature", "number", "No", "Sampling temperature."],
              ],
            },
            table: {
              title: "Response fields",
              columns: ["Field", "Description"],
              rows: [
                ["id", "Unique message ID."],
                ["type", "Object type, always message."],
                ["role", "Message role, always assistant."],
                ["content[]", "Content blocks, for example type text with the response text."],
                ["stop_reason", "Why generation stopped, such as end_turn or max_tokens."],
                ["usage.input_tokens", "Prompt token count."],
                ["usage.output_tokens", "Completion token count."],
              ],
            },
            examplesTitle: "Example",
            examples: [{ title: "Non-streaming", code: stats.anthropicCurl }],
          },
          {
            id: "anthropic-streaming",
            group: "Anthropic API Reference",
            badge: "DOC",
            title: "Streaming (SSE)",
            description: "With stream set to true, /v1/messages returns Anthropic Server-Sent Events instead of a single JSON response.",
            notesTitle: "Event sequence",
            notes: [
              "message_start — once, carries the message skeleton with usage.input_tokens.",
              "content_block_start / content_block_delta — one or more, deltas carry the generated text.",
              "message_delta — once, carries stop_reason and usage.output_tokens.",
              "message_stop — final event, closes the stream.",
            ],
            examplesTitle: "Example",
            examples: [{ title: "Streaming", code: stats.anthropicStreamCurl }],
          },
        ],
      },
      {
        title: "Project Keys",
        items: [
          {
            id: "anthropic-errors",
            group: "Project Keys",
            badge: "REF",
            title: "Errors and Troubleshooting",
            description: "Errors are returned by TokenHub in the same shape as the OpenAI-compatible endpoints.",
            table: {
              title: "Common errors",
              columns: ["Status", "Likely cause", "Action"],
              rows: [
                ["401", "Missing, malformed, disabled, or expired API key.", "Check the x-api-key header and key status."],
                ["403", "Project, key, or model permission does not allow the request.", "Ask your team leader to check project membership and model access."],
                ["404/503", "No enabled healthy route can serve the model.", "Ask an administrator to enable routing or check provider health."],
                ["429", "Project quota, concurrency, or provider resource limit was reached.", "Wait for quota reset or request a quota increase."],
                ["500", "Upstream provider or routing error.", `Search request_id in Request Logs. Current visible log sample: ${formatNumber(stats.requestLogCount)}.`],
              ],
            },
          },
        ],
      },
    ],
  };
}

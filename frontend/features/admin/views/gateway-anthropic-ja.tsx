import { formatNumber } from "../domain/formatting";
import { type GatewayDocBundle, type GatewayDocStats } from "./gateway-view";

export function gatewayJapaneseAnthropicDocs(stats: GatewayDocStats): GatewayDocBundle {
  return {
    defaultDocID: "anthropic-quickstart",
    nav: {
      title: "API ドキュメント",
      subtitle: "LiteLLM ゲートウェイ経由の Anthropic 互換利用",
      searchPlaceholder: "エンドポイント、パラメータ、エラーを検索",
      noResults: "一致する API ドキュメントがありません",
    },
    eyebrow: "Anthropic API ドキュメント",
    title: "Anthropic API でモデルを呼び出す",
    description: "LiteLLM ゲートウェイ経由で Claude Code や任意の Anthropic 互換クライアントを利用できます。認証・クォータ・課金は引き続き TokenHub が担います。",
    languageLabel: "ドキュメント言語",
    protocolLabel: "API プロトコル",
    quickInfoLabel: "API の基本情報",
    quickCards: {
      baseURL: "Anthropic Base URL",
      authorization: "x-api-key",
      sampleModel: "サンプルモデル",
      currentConfig: "Claude Code 設定",
      activeRoutes: "環境変数 2 件",
      apiKeys: "ANTHROPIC_BASE_URL + ANTHROPIC_API_KEY",
    },
    groups: [
      {
        title: "はじめに",
        items: [
          {
            id: "anthropic-quickstart",
            group: "はじめに",
            badge: "GUIDE",
            title: "クイックスタート（Claude Code）",
            description: "Claude Code を LiteLLM ゲートウェイに向けます。Anthropic Messages リクエストは OpenAI 形式に変換され、TokenHub がプロジェクト API キーで認証します。",
            details: [
              { label: "Anthropic Base URL", value: stats.anthropicBaseURL },
              { label: "認証ヘッダー", value: "x-api-key: <API キー>" },
              { label: "サンプルモデル", value: stats.sampleModel },
              { label: "ゲートウェイ", value: "LiteLLM（プロトコル変換のみ）" },
            ],
            notesTitle: "呼び出し手順",
            notes: [
              "OpenAI 互換エンドポイントと同じプロジェクト API キーを使用します。認証・クォータ・課金は TokenHub に集約されています。",
              "ANTHROPIC_BASE_URL には TokenHub ではなく LiteLLM ゲートウェイのアドレスを指定してください。",
              "モデル ID は両プロトコルで同一です。TokenHub の Base URL で GET /v1/models を呼んで確認できます。",
              "呼び出しに失敗した場合は、レスポンスの request_id を Request Logs で検索してください。",
            ],
            examplesTitle: "Claude Code の設定",
            examples: [
              {
                title: "環境変数",
                code: `export ANTHROPIC_BASE_URL=${stats.anthropicBaseURL}\nexport ANTHROPIC_API_KEY=YOUR_TOKENHUB_API_KEY`,
              },
              { title: "最初のリクエスト", code: stats.anthropicCurl },
            ],
          },
          {
            id: "anthropic-authentication",
            group: "はじめに",
            badge: "AUTH",
            title: "認証",
            description: "Anthropic API は Authorization: Bearer ではなく x-api-key ヘッダーで認証します。同じ TokenHub プロジェクト API キーを使用します。",
            table: {
              title: "必須ヘッダー",
              columns: ["ヘッダー", "必須", "値"],
              rows: [
                ["x-api-key", "はい", "YOUR_TOKENHUB_API_KEY"],
                ["anthropic-version", "はい", stats.anthropicVersion],
                ["Content-Type", "POST リクエスト", "application/json"],
              ],
            },
            notesTitle: "権限チェック",
            notes: [
              "キーが有効で、アクティブなプロジェクトに紐付いている必要があります。",
              "リクエストしたモデルがプロジェクトに公開され、有効なルートが 1 つ以上必要です。",
              "利用量はキーのプロジェクトに帰属し、OpenAI 互換エンドポイントと同一です。",
            ],
          },
        ],
      },
      {
        title: "Anthropic API リファレンス",
        items: [
          {
            id: "anthropic-messages",
            group: "Anthropic API リファレンス",
            method: "POST",
            path: "/v1/messages",
            title: "メッセージ作成",
            description: "Anthropic Messages API でモデル応答を生成します。LiteLLM ゲートウェイがリクエストを OpenAI 形式に変換して TokenHub に転送します。",
            params: {
              title: "リクエストボディ",
              columns: ["フィールド", "型", "必須", "説明"],
              rows: [
                ["model", "string", "はい", `/v1/models のモデル ID（例: ${stats.sampleModel}）`],
                ["max_tokens", "integer", "はい", "最大生成トークン数。Anthropic API では必須です。"],
                ["messages", "array", "はい", "user または assistant ロールの会話メッセージ。"],
                ["system", "string", "いいえ", "会話に適用するシステムプロンプト。"],
                ["stream", "boolean", "いいえ", "true の場合、Anthropic SSE を返します。"],
                ["temperature", "number", "いいえ", "サンプリング温度。"],
              ],
            },
            table: {
              title: "レスポンスフィールド",
              columns: ["フィールド", "説明"],
              rows: [
                ["id", "一意のメッセージ ID。"],
                ["type", "オブジェクトタイプ。常に message。"],
                ["role", "メッセージロール。常に assistant。"],
                ["content[]", "コンテンツブロック（例: type が text の応答テキスト）。"],
                ["stop_reason", "生成停止理由（end_turn、max_tokens など）。"],
                ["usage.input_tokens", "入力トークン数。"],
                ["usage.output_tokens", "出力トークン数。"],
              ],
            },
            examplesTitle: "例",
            examples: [{ title: "非ストリーミング", code: stats.anthropicCurl }],
          },
          {
            id: "anthropic-streaming",
            group: "Anthropic API リファレンス",
            badge: "DOC",
            title: "ストリーミング（SSE）",
            description: "stream を true にすると、/v1/messages は単一の JSON ではなく Anthropic Server-Sent Events を返します。",
            notesTitle: "イベントシーケンス",
            notes: [
              "message_start — 1 回。メッセージ骨格と usage.input_tokens を含みます。",
              "content_block_start / content_block_delta — 1 回以上。delta が生成テキストを運びます。",
              "message_delta — 1 回。stop_reason と usage.output_tokens を含みます。",
              "message_stop — 最終イベント。ストリームを閉じます。",
            ],
            examplesTitle: "例",
            examples: [{ title: "ストリーミング", code: stats.anthropicStreamCurl }],
          },
        ],
      },
      {
        title: "プロジェクトキー",
        items: [
          {
            id: "anthropic-errors",
            group: "プロジェクトキー",
            badge: "REF",
            title: "エラーとトラブルシューティング",
            description: "エラーは TokenHub から返され、OpenAI 互換エンドポイントと同じ形式です。",
            table: {
              title: "よくあるエラー",
              columns: ["ステータス", "主な原因", "対処"],
              rows: [
                ["401", "API キーの欠落・不正・無効・期限切れ。", "x-api-key ヘッダーとキーの状態を確認してください。"],
                ["403", "プロジェクト・キー・モデルの権限不足。", "チームリーダーにプロジェクトメンバーシップとモデル権限を確認してください。"],
                ["404/503", "モデルを提供できる有効なルートがありません。", "管理者にルーティング有効化や Provider の健全性を確認してください。"],
                ["429", "プロジェクトのクォータ・同時実行数・Provider リソース上限。", "クォータのリセットを待つか、増量を申請してください。"],
                ["500", "上流 Provider またはルーティングのエラー。", `Request Logs で request_id を検索してください。現在のログサンプル: ${formatNumber(stats.requestLogCount)} 件。`],
              ],
            },
          },
        ],
      },
    ],
  };
}

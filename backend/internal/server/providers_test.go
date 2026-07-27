package server

import (
	"strings"
	"testing"
)

func TestParseSSEUsageLine(t *testing.T) {
	tests := []struct {
		name     string
		line     string
		wantOK   bool
		wantOKFn func(u Usage) bool
	}{
		{
			name:   "valid usage chunk",
			line:   `data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":20,"total_tokens":30}}`,
			wantOK: true,
			wantOKFn: func(u Usage) bool {
				return u.PromptTokens == 10 && u.CompletionTokens == 20 && u.TotalTokens == 30
			},
		},
		{
			name:   "usage with zero tokens",
			line:   `data: {"usage":{"prompt_tokens":0,"completion_tokens":0,"total_tokens":0}}`,
			wantOK: false,
		},
		{
			name:   "non-data line",
			line:   ":heartbeat",
			wantOK: false,
		},
		{
			name:   "DONE sentinel",
			line:   "data: [DONE]",
			wantOK: false,
		},
		{
			name:   "malformed json",
			line:   "data: {invalid}",
			wantOK: false,
		},
		{
			name:   "data line without usage",
			line:   `data: {"choices":[{"delta":{"content":"hello"}}]}`,
			wantOK: false,
		},
		{
			name:   "empty line",
			line:   "",
			wantOK: false,
		},
		{
			name:   "no data prefix",
			line:   "event: message",
			wantOK: false,
		},
		{
			name:   "usage with input_tokens alias",
			line:   `data: {"usage":{"input_tokens":5,"output_tokens":15,"total_tokens":20}}`,
			wantOK: true,
			wantOKFn: func(u Usage) bool {
				return u.PromptTokens == 5 && u.CompletionTokens == 15 && u.TotalTokens == 20
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			u, ok := parseSSEUsageLine(tt.line)
			if ok != tt.wantOK {
				t.Errorf("ok = %v, want %v (usage=%+v)", ok, tt.wantOK, u)
			}
			if ok && tt.wantOKFn != nil && !tt.wantOKFn(u) {
				t.Errorf("unexpected usage values: %+v", u)
			}
		})
	}
}

func TestStreamSSEAndExtractUsage(t *testing.T) {
	t.Run("extracts usage from last chunk", func(t *testing.T) {
		input := strings.NewReader(
			"data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n" +
				"data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":5,\"completion_tokens\":3,\"total_tokens\":8}}\n" +
				"data: [DONE]\n",
		)
		var output strings.Builder
		usage, err := streamSSEAndExtractUsage(input, &output)
		if err != nil {
			t.Fatal(err)
		}
		if usage.TotalTokens != 8 {
			t.Errorf("expected total_tokens=8, got %d", usage.TotalTokens)
		}
	})

	t.Run("returns zero usage when no usage chunk present", func(t *testing.T) {
		input := strings.NewReader(
			"data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n" +
				"data: [DONE]\n",
		)
		var output strings.Builder
		usage, err := streamSSEAndExtractUsage(input, &output)
		if err != nil {
			t.Fatal(err)
		}
		if usage.TotalTokens != 0 {
			t.Errorf("expected total_tokens=0, got %d", usage.TotalTokens)
		}
	})

	t.Run("empty stream", func(t *testing.T) {
		input := strings.NewReader("")
		var output strings.Builder
		usage, err := streamSSEAndExtractUsage(input, &output)
		if err != nil {
			t.Fatal(err)
		}
		if usage.TotalTokens != 0 {
			t.Errorf("expected zero usage for empty stream, got %+v", usage)
		}
	})
}

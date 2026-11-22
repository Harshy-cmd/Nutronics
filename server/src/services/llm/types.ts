export interface LLMMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  toolCalls?: LLMToolCall[];
  toolCallId?: string;
}

export interface LLMToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface LLMToolResult {
  toolCallId: string;
  name: string;
  result: Record<string, any>;
}

export interface LLMUsage {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface LLMResponse {
  text: string;
  toolCalls?: LLMToolCall[];
  finishReason: "STOP" | "TOOL_CALLS" | "MAX_TOKENS" | "SAFETY" | "ERROR";
  usage?: LLMUsage;
}

export interface LLMToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface AttemptBudget {
  totalAttempts: number;
  maxAttempts: number;
  lastUpstreamError?: { status?: number; message?: string };
  attemptsMade?: number;
}

export interface AttemptTrace {
  attempt: number;
  httpStatus?: number;
  elapsedMs: number;
  errorDetail?: string;
  retryAfterMs?: number;
  backoffSleepMs?: number;
}

export interface LLMRequestOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: LLMToolDeclaration[] | Record<string, any>[];
  responseSchema?: Record<string, any>;
  responseMimeType?: string;
  timeoutMs?: number;
  deadline?: number;
  attemptBudget?: AttemptBudget;
  sleepFn?: (ms: number) => Promise<void>;
  onAttempt?: (trace: AttemptTrace) => void;
}

export interface LLMProvider {
  readonly providerName: string;
  generateResponse(
    messages: LLMMessage[],
    options?: LLMRequestOptions
  ): Promise<LLMResponse>;
}

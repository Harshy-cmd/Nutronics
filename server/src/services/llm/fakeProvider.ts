import { LLMMessage, LLMProvider, LLMRequestOptions, LLMResponse } from "./types.js";

export interface RecordedLLMRequest {
  timestamp: string;
  messages: LLMMessage[];
  options?: LLMRequestOptions;
}

/**
 * FakeProvider for testing and offline execution.
 * Records every request received for inspection by privacy/redaction/consent test suites.
 * Returns pre-scripted responses or a safe default mock answer.
 */
export class FakeProvider implements LLMProvider {
  public readonly providerName = "FakeProvider";
  private recordedRequests: RecordedLLMRequest[] = [];
  private responseQueue: LLMResponse[] = [];
  private defaultResponse: LLMResponse = {
    text: "This is a simulated assistant response from FakeProvider.",
    finishReason: "STOP",
    usage: { promptTokens: 10, candidatesTokens: 10, totalTokens: 20 },
  };

  /**
   * Enqueue a specific response to be returned on subsequent generateResponse calls (FIFO).
   */
  public enqueueResponse(res: LLMResponse): void {
    this.responseQueue.push(res);
  }

  /**
   * Clear any remaining responses in the queue.
   */
  public clearQueue(): void {
    this.responseQueue = [];
  }

  /**
   * Set fallback response returned when the scripted queue is empty.
   */
  public setDefaultResponse(res: LLMResponse): void {
    this.defaultResponse = res;
  }

  public async generateResponse(
    messages: LLMMessage[],
    options?: LLMRequestOptions
  ): Promise<LLMResponse> {
    // Deep clone to preserve exact state at time of call
    this.recordedRequests.push({
      timestamp: new Date().toISOString(),
      messages: JSON.parse(JSON.stringify(messages)),
      options: options ? JSON.parse(JSON.stringify(options)) : undefined,
    });

    if (this.responseQueue.length > 0) {
      return this.responseQueue.shift()!;
    }
    return JSON.parse(JSON.stringify(this.defaultResponse));
  }

  public getRecordedRequests(): RecordedLLMRequest[] {
    return [...this.recordedRequests];
  }

  public getLastRequest(): RecordedLLMRequest | undefined {
    return this.recordedRequests[this.recordedRequests.length - 1];
  }

  public clear(): void {
    this.recordedRequests = [];
    this.responseQueue = [];
  }
}

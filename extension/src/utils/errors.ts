/**
 * Error handling utilities for the browser agent
 */

/**
 * Custom error types for better error categorization
 */
export class AgentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly recoverable: boolean = false,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AgentError';
  }
}

export class ConnectionError extends AgentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'CONNECTION_ERROR', true, details);
    this.name = 'ConnectionError';
  }
}

export class TimeoutError extends AgentError {
  constructor(message: string, timeoutMs: number) {
    super(message, 'TIMEOUT_ERROR', true, { timeoutMs });
    this.name = 'TimeoutError';
  }
}

export class ActionError extends AgentError {
  constructor(
    message: string, 
    public readonly action: string,
    public readonly recoverable: boolean = true,
    details?: Record<string, unknown>
  ) {
    super(message, 'ACTION_ERROR', recoverable, { action, ...details });
    this.name = 'ActionError';
  }
}

export class LLMError extends AgentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'LLM_ERROR', true, details);
    this.name = 'LLMError';
  }
}

export class DOMError extends AgentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'DOM_ERROR', true, details);
    this.name = 'DOMError';
  }
}

/**
 * Error codes for standardized error handling
 */
export const ErrorCodes = {
  // Connection errors
  CONNECTION_FAILED: 'CONNECTION_FAILED',
  CONNECTION_LOST: 'CONNECTION_LOST',
  RECONNECT_FAILED: 'RECONNECT_FAILED',
  
  // Task errors
  TASK_TIMEOUT: 'TASK_TIMEOUT',
  TASK_CANCELLED: 'TASK_CANCELLED',
  TASK_MAX_STEPS: 'TASK_MAX_STEPS',
  
  // Action errors
  ELEMENT_NOT_FOUND: 'ELEMENT_NOT_FOUND',
  ACTION_FAILED: 'ACTION_FAILED',
  NAVIGATION_FAILED: 'NAVIGATION_FAILED',
  
  // LLM errors
  LLM_RATE_LIMIT: 'LLM_RATE_LIMIT',
  LLM_INVALID_RESPONSE: 'LLM_INVALID_RESPONSE',
  LLM_API_ERROR: 'LLM_API_ERROR',
  
  // Chrome API errors
  CHROME_API_ERROR: 'CHROME_API_ERROR',
  DEBUGGER_ATTACH_FAILED: 'DEBUGGER_ATTACH_FAILED',
  SCRIPT_INJECTION_FAILED: 'SCRIPT_INJECTION_FAILED',
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];

/**
 * Wrap async functions with error handling
 */
export async function withErrorHandling<T>(
  fn: () => Promise<T>,
  context: string,
  onError?: (error: Error) => void
): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error(`[${context}] Error:`, err.message);
    onError?.(err);
    return null;
  }
}

/**
 * Retry a function with exponential backoff
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    backoffMultiplier?: number;
    shouldRetry?: (error: Error, attempt: number) => boolean;
    onRetry?: (error: Error, attempt: number, delayMs: number) => void;
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 30000,
    backoffMultiplier = 2,
    shouldRetry = () => true,
    onRetry,
  } = options;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      
      if (attempt >= maxRetries || !shouldRetry(lastError, attempt)) {
        throw lastError;
      }

      const delay = Math.min(
        baseDelayMs * Math.pow(backoffMultiplier, attempt),
        maxDelayMs
      );
      
      onRetry?.(lastError, attempt + 1, delay);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError || new Error('Retry failed with no error captured');
}

/**
 * Create a timeout wrapper for promises
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = 'Operation timed out'
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new TimeoutError(timeoutMessage, timeoutMs));
    }, timeoutMs);

    promise
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * Safe JSON parse with error handling
 */
export function safeJsonParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

/**
 * Extract error message from unknown error
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'An unknown error occurred';
}

/**
 * Check if error is recoverable
 */
export function isRecoverableError(error: unknown): boolean {
  if (error instanceof AgentError) {
    return error.recoverable;
  }
  // Network errors are typically recoverable
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return (
      message.includes('network') ||
      message.includes('timeout') ||
      message.includes('rate limit') ||
      message.includes('temporary')
    );
  }
  return false;
}

/**
 * Format error for display to user
 */
export function formatErrorForUser(error: unknown): string {
  if (error instanceof TimeoutError) {
    return `Operation timed out after ${error.details?.timeoutMs}ms. Please try again.`;
  }
  if (error instanceof ConnectionError) {
    return 'Lost connection to the extension. Attempting to reconnect...';
  }
  if (error instanceof LLMError) {
    return 'AI service temporarily unavailable. Please try again in a moment.';
  }
  if (error instanceof ActionError) {
    return `Failed to perform action: ${error.action}. ${error.message}`;
  }
  if (error instanceof AgentError) {
    return error.message;
  }
  return getErrorMessage(error);
}

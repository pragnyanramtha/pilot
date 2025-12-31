/**
 * Tests for error handling utilities
 */

import { describe, it, expect, vi } from 'vitest';
import {
  AgentError,
  ConnectionError,
  TimeoutError,
  ActionError,
  LLMError,
  DOMError,
  withErrorHandling,
  withRetry,
  withTimeout,
  safeJsonParse,
  getErrorMessage,
  isRecoverableError,
  formatErrorForUser,
} from '../extension/src/utils/errors';

describe('Custom Error Classes', () => {
  describe('AgentError', () => {
    it('should create error with code and recoverable flag', () => {
      const error = new AgentError('Test error', 'TEST_CODE', true, { foo: 'bar' });
      expect(error.message).toBe('Test error');
      expect(error.code).toBe('TEST_CODE');
      expect(error.recoverable).toBe(true);
      expect(error.details).toEqual({ foo: 'bar' });
      expect(error.name).toBe('AgentError');
    });
  });

  describe('ConnectionError', () => {
    it('should create recoverable connection error', () => {
      const error = new ConnectionError('Connection lost');
      expect(error.code).toBe('CONNECTION_ERROR');
      expect(error.recoverable).toBe(true);
      expect(error.name).toBe('ConnectionError');
    });
  });

  describe('TimeoutError', () => {
    it('should include timeout duration in details', () => {
      const error = new TimeoutError('Timed out', 5000);
      expect(error.code).toBe('TIMEOUT_ERROR');
      expect(error.details?.timeoutMs).toBe(5000);
    });
  });

  describe('ActionError', () => {
    it('should include action name', () => {
      const error = new ActionError('Click failed', 'click', true);
      expect(error.action).toBe('click');
      expect(error.recoverable).toBe(true);
    });
  });
});

describe('withErrorHandling', () => {
  it('should return result on success', async () => {
    const result = await withErrorHandling(
      async () => 'success',
      'test'
    );
    expect(result).toBe('success');
  });

  it('should return null and call onError on failure', async () => {
    const onError = vi.fn();
    const result = await withErrorHandling(
      async () => { throw new Error('fail'); },
      'test',
      onError
    );
    expect(result).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
  });
});

describe('withRetry', () => {
  it('should succeed on first try', async () => {
    const fn = vi.fn().mockResolvedValue('success');
    const result = await withRetry(fn, { maxRetries: 3 });
    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('should retry on failure and succeed', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValue('success');
    
    const result = await withRetry(fn, { 
      maxRetries: 3,
      baseDelayMs: 10,
    });
    
    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('should throw after max retries', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('always fails'));
    
    await expect(withRetry(fn, { 
      maxRetries: 2,
      baseDelayMs: 10,
    })).rejects.toThrow('always fails');
    
    expect(fn).toHaveBeenCalledTimes(3); // Initial + 2 retries
  });

  it('should respect shouldRetry callback', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('non-retryable'));
    
    await expect(withRetry(fn, {
      maxRetries: 3,
      shouldRetry: () => false,
    })).rejects.toThrow('non-retryable');
    
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('withTimeout', () => {
  it('should resolve before timeout', async () => {
    const result = await withTimeout(
      Promise.resolve('done'),
      1000
    );
    expect(result).toBe('done');
  });

  it('should reject on timeout', async () => {
    await expect(withTimeout(
      new Promise((resolve) => setTimeout(resolve, 100)),
      10,
      'Test timeout'
    )).rejects.toThrow('Test timeout');
  });
});

describe('safeJsonParse', () => {
  it('should parse valid JSON', () => {
    const result = safeJsonParse('{"foo": "bar"}', {});
    expect(result).toEqual({ foo: 'bar' });
  });

  it('should return fallback for invalid JSON', () => {
    const result = safeJsonParse('invalid', { default: true });
    expect(result).toEqual({ default: true });
  });
});

describe('getErrorMessage', () => {
  it('should extract message from Error', () => {
    expect(getErrorMessage(new Error('test'))).toBe('test');
  });

  it('should return string as-is', () => {
    expect(getErrorMessage('string error')).toBe('string error');
  });

  it('should return default for unknown', () => {
    expect(getErrorMessage(null)).toBe('An unknown error occurred');
  });
});

describe('isRecoverableError', () => {
  it('should return true for recoverable AgentError', () => {
    expect(isRecoverableError(new ConnectionError('test'))).toBe(true);
  });

  it('should return false for non-recoverable AgentError', () => {
    expect(isRecoverableError(new AgentError('test', 'CODE', false))).toBe(false);
  });

  it('should detect network errors as recoverable', () => {
    expect(isRecoverableError(new Error('network error'))).toBe(true);
  });
});

describe('formatErrorForUser', () => {
  it('should format TimeoutError', () => {
    const msg = formatErrorForUser(new TimeoutError('test', 5000));
    expect(msg).toContain('5000ms');
  });

  it('should format ConnectionError', () => {
    const msg = formatErrorForUser(new ConnectionError('test'));
    expect(msg).toContain('connection');
  });

  it('should format ActionError with action name', () => {
    const msg = formatErrorForUser(new ActionError('test', 'click'));
    expect(msg).toContain('click');
  });
});

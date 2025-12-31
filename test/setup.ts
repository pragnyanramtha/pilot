/**
 * Test setup file for Vitest
 */

import { vi, beforeEach } from 'vitest';

// Type definitions for Chrome storage callbacks
type StorageGetCallback = (items: Record<string, unknown>) => void;
type StorageSetCallback = () => void;
type StorageRemoveCallback = () => void;
type DebuggerCallback = (result?: object) => void;

// Mock Chrome APIs
const mockChrome = {
  runtime: {
    connect: vi.fn(() => ({
      postMessage: vi.fn(),
      onMessage: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
      onDisconnect: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
      disconnect: vi.fn(),
    })),
    onConnect: {
      addListener: vi.fn(),
    },
    onInstalled: {
      addListener: vi.fn(),
    },
    onMessage: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    sendMessage: vi.fn(),
    lastError: null as { message?: string } | null,
    id: 'test-extension-id',
  },
  storage: {
    local: {
      get: vi.fn((_keys: string | string[], callback?: StorageGetCallback) => {
        callback?.({});
        return Promise.resolve({});
      }),
      set: vi.fn((_items: Record<string, unknown>, callback?: StorageSetCallback) => {
        callback?.();
        return Promise.resolve();
      }),
      remove: vi.fn((_keys: string | string[], callback?: StorageRemoveCallback) => {
        callback?.();
        return Promise.resolve();
      }),
    },
    sync: {
      get: vi.fn((_keys: string | string[], callback?: StorageGetCallback) => {
        callback?.({});
        return Promise.resolve({});
      }),
      set: vi.fn((_items: Record<string, unknown>, callback?: StorageSetCallback) => {
        callback?.();
        return Promise.resolve();
      }),
    },
  },
  tabs: {
    query: vi.fn(() => Promise.resolve([{ id: 1, url: 'https://example.com' }])),
    get: vi.fn((tabId: number) => Promise.resolve({ id: tabId, url: 'https://example.com' })),
    sendMessage: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
  debugger: {
    attach: vi.fn((_target: object, _version: string, callback?: DebuggerCallback) => callback?.()),
    detach: vi.fn((_target: object, callback?: DebuggerCallback) => callback?.()),
    sendCommand: vi.fn((_target: object, _method: string, _params?: object, callback?: DebuggerCallback) => callback?.({})),
    onEvent: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    onDetach: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  scripting: {
    executeScript: vi.fn(() => Promise.resolve([{ result: {} }])),
  },
  sidePanel: {
    setOptions: vi.fn(),
    setPanelBehavior: vi.fn(),
  },
  windows: {
    getCurrent: vi.fn(() => Promise.resolve({ id: 1 })),
  },
};

// Assign mock to global
(globalThis as unknown as { chrome: typeof mockChrome }).chrome = mockChrome;

// Mock console methods for cleaner test output
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'debug').mockImplementation(() => {});
vi.spyOn(console, 'info').mockImplementation(() => {});

// Keep error and warn visible for test debugging
// vi.spyOn(console, 'error').mockImplementation(() => {});
// vi.spyOn(console, 'warn').mockImplementation(() => {});

// Reset mocks before each test
beforeEach(() => {
  vi.clearAllMocks();
  mockChrome.runtime.lastError = null;
});

// Export for use in tests
export { mockChrome };

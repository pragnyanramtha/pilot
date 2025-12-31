import { useState, useEffect, useRef, useCallback } from 'react';
import { Message, MessageType, Settings, DEFAULT_SETTINGS, ChatMessage, TaskState } from '../types';

// Constants for reconnection
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY_MS = 1000;
const RECONNECT_BACKOFF_MULTIPLIER = 1.5;

export interface ConnectionError {
  type: 'connection_failed' | 'message_failed' | 'chrome_unavailable';
  message: string;
  timestamp: number;
  retryCount?: number;
}

export function useBackgroundConnection() {
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUnmountedRef = useRef(false);
  
  const [isConnected, setIsConnected] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<ConnectionError | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [taskState, setTaskState] = useState<TaskState>({
    isRunning: false,
    currentStep: 0,
    maxSteps: 25,
    taskId: null,
  });

  // Add a message to the chat
  const addMessage = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [
      ...prev,
      {
        ...msg,
        id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      },
    ]);
  }, []);

  // Safe message send with error handling
  const sendMessage = useCallback((message: Message): boolean => {
    if (!portRef.current) {
      console.warn('Cannot send message: not connected');
      return false;
    }
    
    try {
      portRef.current.postMessage(message);
      return true;
    } catch (error) {
      console.error('Failed to send message:', error);
      setConnectionError({
        type: 'message_failed',
        message: `Failed to send message: ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: Date.now(),
      });
      return false;
    }
  }, []);

  // Message handler
  const createMessageHandler = useCallback(() => {
    return (message: Message) => {
      console.log('Received message from background:', message);
      const timestamp = message.timestamp || Date.now();

      switch (message.type) {
        case MessageType.SETTINGS_UPDATED:
          console.log('Settings updated:', message.payload);
          setSettings(message.payload as Settings);
          break;

        case MessageType.TASK_STARTED:
        case 'task_started':
          setTaskState((prev) => ({
            ...prev,
            isRunning: true,
            currentStep: 0,
            taskId: message.taskId || null,
          }));
          break;

        case MessageType.STEP_STARTED:
        case 'step_started':
          setTaskState((prev) => ({
            ...prev,
            currentStep: message.payload?.step ?? prev.currentStep,
            maxSteps: message.payload?.maxSteps ?? prev.maxSteps,
          }));
          break;

        case MessageType.AGENT_THINKING:
        case 'agent_thinking':
          break;

        case MessageType.ACTION_STARTED:
        case 'action_started':
          break;

        case MessageType.ACTION_COMPLETED:
        case 'action_completed':
          break;

        case MessageType.TASK_COMPLETED:
        case 'task_completed':
          setTaskState((prev) => ({
            ...prev,
            isRunning: false,
            taskId: null,
          }));
          setMessages((prev) => [...prev, {
            id: `msg_${Date.now()}`,
            type: 'agent',
            content: message.payload?.message ?? 'Task completed!',
            timestamp,
          }]);
          break;

        case MessageType.TASK_FAILED:
        case 'task_failed':
          setTaskState((prev) => ({
            ...prev,
            isRunning: false,
            taskId: null,
          }));
          setMessages((prev) => [...prev, {
            id: `msg_${Date.now()}`,
            type: 'agent',
            content: message.payload?.error ?? message.payload?.message ?? 'Something went wrong. Please try again.',
            timestamp,
          }]);
          break;

        case MessageType.TASK_CANCELLED:
        case 'task_cancelled':
          setTaskState((prev) => ({
            ...prev,
            isRunning: false,
            taskId: null,
          }));
          setMessages((prev) => [...prev, {
            id: `msg_${Date.now()}`,
            type: 'system',
            content: 'Task cancelled',
            timestamp,
          }]);
          break;
      }
    };
  }, []);

  // Connect to background with reconnection logic
  const connect = useCallback(() => {
    // Check if chrome runtime is available
    if (typeof chrome === 'undefined' || !chrome.runtime?.connect) {
      console.error('Chrome runtime not available');
      setConnectionError({
        type: 'chrome_unavailable',
        message: 'Chrome extension API is not available. Please make sure this is running as a Chrome extension.',
        timestamp: Date.now(),
      });
      return;
    }

    // Clear any previous connection
    if (portRef.current) {
      try {
        portRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      portRef.current = null;
    }

    try {
      console.log(`Connecting to background (attempt ${reconnectAttemptRef.current + 1})...`);
      const port = chrome.runtime.connect({ name: 'sidepanel' });
      portRef.current = port;
      
      const messageHandler = createMessageHandler();
      port.onMessage.addListener(messageHandler);

      port.onDisconnect.addListener(() => {
        const lastError = chrome.runtime.lastError;
        console.log('Disconnected from background:', lastError?.message || 'No error');
        
        setIsConnected(false);
        portRef.current = null;

        // If task was running, notify user
        setTaskState((prev) => {
          if (prev.isRunning) {
            setMessages((msgs) => [...msgs, {
              id: `msg_${Date.now()}`,
              type: 'system',
              content: 'Connection lost. Task may have been interrupted.',
              timestamp: Date.now(),
              status: 'error',
            }]);
            return { ...prev, isRunning: false, taskId: null };
          }
          return prev;
        });

        // Attempt reconnection if not unmounted
        if (!isUnmountedRef.current && reconnectAttemptRef.current < MAX_RECONNECT_ATTEMPTS) {
          const delay = RECONNECT_DELAY_MS * Math.pow(RECONNECT_BACKOFF_MULTIPLIER, reconnectAttemptRef.current);
          console.log(`Will attempt reconnection in ${delay}ms...`);
          setIsReconnecting(true);
          setConnectionError({
            type: 'connection_failed',
            message: `Connection lost. Reconnecting...`,
            timestamp: Date.now(),
            retryCount: reconnectAttemptRef.current + 1,
          });
          
          reconnectTimeoutRef.current = setTimeout(() => {
            reconnectAttemptRef.current++;
            connect();
          }, delay);
        } else if (reconnectAttemptRef.current >= MAX_RECONNECT_ATTEMPTS) {
          setIsReconnecting(false);
          setConnectionError({
            type: 'connection_failed',
            message: 'Failed to reconnect after multiple attempts. Please reload the extension.',
            timestamp: Date.now(),
            retryCount: reconnectAttemptRef.current,
          });
        }
      });

      // Connection successful
      setIsConnected(true);
      setIsReconnecting(false);
      setConnectionError(null);
      reconnectAttemptRef.current = 0;
      console.log('Connected to background');

      // Request initial settings
      console.log('Requesting settings...');
      port.postMessage({ type: MessageType.GET_SETTINGS });

    } catch (error) {
      console.error('Failed to connect to background:', error);
      setConnectionError({
        type: 'connection_failed',
        message: `Failed to connect: ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: Date.now(),
      });
      
      // Retry connection
      if (!isUnmountedRef.current && reconnectAttemptRef.current < MAX_RECONNECT_ATTEMPTS) {
        const delay = RECONNECT_DELAY_MS * Math.pow(RECONNECT_BACKOFF_MULTIPLIER, reconnectAttemptRef.current);
        setIsReconnecting(true);
        reconnectTimeoutRef.current = setTimeout(() => {
          reconnectAttemptRef.current++;
          connect();
        }, delay);
      }
    }
  }, [createMessageHandler]);

  // Initial connection
  useEffect(() => {
    isUnmountedRef.current = false;
    connect();

    return () => {
      isUnmountedRef.current = true;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (portRef.current) {
        try {
          portRef.current.disconnect();
        } catch {
          // Ignore disconnect errors on unmount
        }
      }
    };
  }, [connect]);

  // Manual reconnect function
  const reconnect = useCallback(() => {
    reconnectAttemptRef.current = 0;
    setConnectionError(null);
    connect();
  }, [connect]);

  // Send a new task
  const sendTask = useCallback(async (task: string) => {
    if (!portRef.current || taskState.isRunning) {
      if (!portRef.current) {
        addMessage({
          type: 'system',
          content: 'Error: Not connected to extension. Please wait for reconnection or reload.',
          timestamp: Date.now(),
          status: 'error',
        });
      }
      return;
    }

    // Get current tab
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        addMessage({
          type: 'system',
          content: 'Error: No active tab found',
          timestamp: Date.now(),
          status: 'error',
        });
        return;
      }

      // Add user message
      addMessage({
        type: 'user',
        content: task,
        timestamp: Date.now(),
      });

      // Send to background
      const sent = sendMessage({
        type: MessageType.NEW_TASK,
        payload: { task, tabId: tab.id },
      });

      if (!sent) {
        addMessage({
          type: 'system',
          content: 'Failed to send task. Please try again.',
          timestamp: Date.now(),
          status: 'error',
        });
      }
    } catch (error) {
      console.error('Error sending task:', error);
      addMessage({
        type: 'system',
        content: `Error: ${error instanceof Error ? error.message : 'Failed to send task'}`,
        timestamp: Date.now(),
        status: 'error',
      });
    }
  }, [taskState.isRunning, addMessage, sendMessage]);

  // Cancel current task
  const cancelTask = useCallback(() => {
    sendMessage({ type: MessageType.CANCEL_TASK });
  }, [sendMessage]);

  // Save settings
  const saveSettings = useCallback((newSettings: Settings) => {
    if (!portRef.current) {
      console.error('No port connection, cannot save settings');
      return;
    }
    console.log('Saving settings:', newSettings);
    sendMessage({
      type: MessageType.SAVE_SETTINGS,
      payload: newSettings,
    });
  }, [sendMessage]);

  // Clear messages
  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  return {
    isConnected,
    isReconnecting,
    connectionError,
    settings,
    messages,
    taskState,
    sendTask,
    cancelTask,
    saveSettings,
    clearMessages,
    addMessage,
    reconnect,
  };
}

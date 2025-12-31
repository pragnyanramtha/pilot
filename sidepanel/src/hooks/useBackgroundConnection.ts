import { useState, useEffect, useRef, useCallback } from 'react';
import { Message, MessageType, Settings, DEFAULT_SETTINGS, ChatMessage, TaskState } from '../types';

export function useBackgroundConnection() {
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const [isConnected, setIsConnected] = useState(false);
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

  // Connect to background
  useEffect(() => {
    // Check if chrome runtime is available
    if (typeof chrome === 'undefined' || !chrome.runtime?.connect) {
      console.error('Chrome runtime not available');
      return;
    }

    // Message handler defined inside useEffect to have access to state setters
    const messageHandler = (message: Message) => {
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
          // Don't show "Task started" - it's obvious from the UI state
          break;

        case MessageType.STEP_STARTED:
        case 'step_started':
          setTaskState((prev) => ({
            ...prev,
            currentStep: message.payload?.step || prev.currentStep,
            maxSteps: message.payload?.maxSteps || prev.maxSteps,
          }));
          break;

        case MessageType.AGENT_THINKING:
        case 'agent_thinking':
          // Don't show intermediate thinking to user - only show final answer
          break;

        case MessageType.ACTION_STARTED:
        case 'action_started':
          // Don't show action started messages - too noisy
          break;

        case MessageType.ACTION_COMPLETED:
        case 'action_completed':
          // Don't show internal action completions - only the final result matters
          break;

        case MessageType.TASK_COMPLETED:
        case 'task_completed':
          setTaskState((prev) => ({
            ...prev,
            isRunning: false,
            taskId: null,
          }));
          // Show the final answer as an agent message (no status icon needed)
          setMessages((prev) => [...prev, {
            id: `msg_${Date.now()}`,
            type: 'agent',
            content: message.payload?.message || 'Task completed!',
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
            content: message.payload?.error || message.payload?.message || 'Something went wrong. Please try again.',
            timestamp,
            // Don't show error status icon - just show the message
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

    try {
      console.log('Connecting to background...');
      const port = chrome.runtime.connect({ name: 'sidepanel' });
      portRef.current = port;
      setIsConnected(true);
      console.log('Connected to background');

      port.onMessage.addListener(messageHandler);

      port.onDisconnect.addListener(() => {
        console.log('Disconnected from background');
        setIsConnected(false);
        portRef.current = null;
      });

      // Request initial settings
      console.log('Requesting settings...');
      port.postMessage({ type: MessageType.GET_SETTINGS });

      return () => {
        port.disconnect();
      };
    } catch (error) {
      console.error('Failed to connect to background:', error);
    }
  }, []);

  // Send a new task
  const sendTask = useCallback(async (task: string) => {
    if (!portRef.current || taskState.isRunning) return;

    // Get current tab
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
    portRef.current.postMessage({
      type: MessageType.NEW_TASK,
      payload: { task, tabId: tab.id },
    });
  }, [taskState.isRunning, addMessage]);

  // Cancel current task
  const cancelTask = useCallback(() => {
    if (!portRef.current) return;
    portRef.current.postMessage({ type: MessageType.CANCEL_TASK });
  }, []);

  // Save settings
  const saveSettings = useCallback((newSettings: Settings) => {
    if (!portRef.current) {
      console.error('No port connection, cannot save settings');
      return;
    }
    console.log('Saving settings:', newSettings);
    portRef.current.postMessage({
      type: MessageType.SAVE_SETTINGS,
      payload: newSettings,
    });
  }, []);

  // Clear messages
  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  return {
    isConnected,
    settings,
    messages,
    taskState,
    sendTask,
    cancelTask,
    saveSettings,
    clearMessages,
    addMessage,
  };
}

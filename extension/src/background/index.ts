/**
 * Background Service Worker
 * Main entry point for the Chrome extension
 */

import { Agent } from '../agent';
import { MessageType, DEFAULT_SETTINGS, type Settings, type Message } from '../types';
import { logger } from '../utils';

// Store active connections and state
let sidePanelPort: chrome.runtime.Port | null = null;
let currentAgent: Agent | null = null;
let currentTaskId: string | null = null;

// Initialize extension
chrome.runtime.onInstalled.addListener(() => {
  logger.info('🚀 Groq Browser Agent installed');
  
  // Initialize default settings
  chrome.storage.local.get('settings', (result) => {
    if (!result.settings) {
      chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
      logger.info('Initialized default settings');
    } else {
      logger.info('Loaded existing settings', result.settings);
    }
  });

  // Set up side panel behavior
  chrome.sidePanel.setOptions({
    enabled: true,
    path: 'sidepanel/index.html'
  });

  // Set side panel to open on action click
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

// Handle connections from side panel
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'sidepanel') {
    logger.info('📡 Side panel connected');
    sidePanelPort = port;

    port.onMessage.addListener(handleMessage);

    port.onDisconnect.addListener(() => {
      logger.info('📡 Side panel disconnected');
      sidePanelPort = null;
      
      // Cancel any running task
      if (currentAgent) {
        logger.warn('Cancelling running task due to disconnect');
        currentAgent.cancel();
        currentAgent = null;
        currentTaskId = null;
      }
    });
  }
});

// Handle messages from side panel
async function handleMessage(message: Message) {
  logger.debug('📨 Received message:', message.type, message.payload || '');

  switch (message.type) {
    case MessageType.NEW_TASK:
      await handleNewTask(message);
      break;

    case MessageType.CANCEL_TASK:
      handleCancelTask();
      break;

    case MessageType.GET_SETTINGS:
      await handleGetSettings();
      break;

    case MessageType.SAVE_SETTINGS:
      await handleSaveSettings(message.payload as Settings);
      break;
  }
}

// Start a new task
async function handleNewTask(message: Message) {
  const payload = message.payload as { task: string; tabId: number } | undefined;
  
  // Validate payload
  if (!payload || !payload.task || typeof payload.tabId !== 'number') {
    logger.error('Invalid task payload:', payload);
    sendToSidePanel({
      type: MessageType.TASK_FAILED,
      payload: { error: 'Invalid task request. Please try again.' },
    });
    return;
  }

  const { task, tabId } = payload;
  const taskId = generateTaskId();
  currentTaskId = taskId;

  logger.group(`📋 New Task: ${task.substring(0, 50)}...`);
  logger.info('Task ID:', taskId);
  logger.info('Tab ID:', tabId);

  // Get settings
  let settings: Settings;
  try {
    settings = await getSettings();
  } catch (error) {
    logger.error('Failed to load settings:', error);
    logger.groupEnd();
    sendToSidePanel({
      type: MessageType.TASK_FAILED,
      taskId,
      payload: { error: 'Failed to load settings. Please reload the extension.' },
    });
    return;
  }

  logger.debug('Settings loaded:', { 
    model: settings.modelName, 
    maxSteps: settings.maxSteps,
    timeoutMs: settings.timeoutMs 
  });

  if (!settings.groqApiKey) {
    logger.error('No API key configured!');
    logger.groupEnd();
    sendToSidePanel({
      type: MessageType.TASK_FAILED,
      taskId,
      payload: { error: 'Please configure your Groq API key in settings' },
    });
    return;
  }

  // Create agent with mode setting
  logger.agent('Creating agent with model:', settings.modelName, 'mode:', settings.mode || 'fast');
  
  try {
    currentAgent = new Agent(settings.groqApiKey, settings.modelName, {
      maxSteps: settings.maxSteps,
      timeoutMs: settings.timeoutMs || 300000, // Default 5 min timeout
      showHighlights: settings.showHighlights,
      mode: settings.mode || 'fast', // Use fast mode by default
      onEvent: (type, data) => {
        // Forward events to side panel
        sendToSidePanel({
          type: type as MessageType,
          taskId,
          payload: data,
          timestamp: Date.now(),
        });
      },
    });
  } catch (error) {
    logger.error('Failed to create agent:', error);
    logger.groupEnd();
    sendToSidePanel({
      type: MessageType.TASK_FAILED,
      taskId,
      payload: { error: 'Failed to initialize AI agent. Please check your API key and try again.' },
    });
    return;
  }

  // Execute task
  logger.time('Task execution');
  try {
    const result = await currentAgent.execute(task, tabId);
    logger.timeEnd('Task execution');
    
    logger.info('Task result:', result.success ? '✅ Success' : '❌ Failed', result.message?.substring(0, 100));
    
    // Note: task_completed is already sent by the agent via onEvent
    // Only send here if there was an unexpected failure
    if (currentTaskId === taskId && !result.success) {
      sendToSidePanel({
        type: MessageType.TASK_FAILED,
        taskId,
        payload: { 
          error: result.message || 'Task failed. Please try again.',
          mode: settings.mode || 'fast'
        },
      });
    }
  } catch (error) {
    logger.timeEnd('Task execution');
    
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Task threw exception:', errorMessage);
    
    // Provide user-friendly error messages
    let userMessage = errorMessage;
    if (errorMessage.includes('rate limit') || errorMessage.includes('429')) {
      userMessage = 'AI service rate limit reached. Please wait a moment and try again.';
    } else if (errorMessage.includes('API key') || errorMessage.includes('401') || errorMessage.includes('Unauthorized')) {
      userMessage = 'Invalid API key. Please check your Groq API key in settings.';
    } else if (errorMessage.includes('network') || errorMessage.includes('fetch')) {
      userMessage = 'Network error. Please check your internet connection and try again.';
    } else if (errorMessage.includes('timeout')) {
      userMessage = 'Task timed out. Try breaking it into smaller steps.';
    }
    
    if (currentTaskId === taskId) {
      sendToSidePanel({
        type: MessageType.TASK_FAILED,
        taskId,
        payload: { 
          error: userMessage,
          mode: settings.mode || 'fast'
        },
      });
    }
  } finally {
    if (currentTaskId === taskId) {
      currentAgent = null;
      currentTaskId = null;
    }
    logger.groupEnd();
  }
}

// Cancel current task
function handleCancelTask() {
  if (currentAgent) {
    logger.warn('🛑 Cancelling task:', currentTaskId);
    currentAgent.cancel();
    currentAgent = null;
    
    sendToSidePanel({
      type: MessageType.TASK_CANCELLED,
      taskId: currentTaskId || undefined,
    });
    
    currentTaskId = null;
  }
}

// Get settings
async function handleGetSettings() {
  const settings = await getSettings();
  logger.debug('Sending settings to sidepanel');
  sendToSidePanel({
    type: MessageType.SETTINGS_UPDATED,
    payload: settings,
  });
}

// Save settings
async function handleSaveSettings(settings: Settings) {
  logger.info('💾 Saving settings:', { model: settings.modelName, maxSteps: settings.maxSteps });
  await chrome.storage.local.set({ settings });
  sendToSidePanel({
    type: MessageType.SETTINGS_UPDATED,
    payload: settings,
  });
}

// Helper: Get settings from storage
async function getSettings(): Promise<Settings> {
  return new Promise((resolve) => {
    chrome.storage.local.get('settings', (result) => {
      resolve(result.settings || DEFAULT_SETTINGS);
    });
  });
}

// Helper: Send message to side panel
function sendToSidePanel(message: Message) {
  if (sidePanelPort) {
    logger.debug('📤 Sending to sidepanel:', message.type);
    sidePanelPort.postMessage(message);
  }
}

// Helper: Generate unique task ID
function generateTaskId(): string {
  return `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Keep service worker alive (no logging for heartbeat to reduce noise)

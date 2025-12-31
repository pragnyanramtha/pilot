/**
 * Message types for communication between background and sidepanel
 */

export enum MessageType {
  // Task lifecycle
  NEW_TASK = 'new_task',
  CANCEL_TASK = 'cancel_task',
  TASK_STATUS = 'task_status',
  
  // Events from background
  TASK_STARTED = 'task_started',
  TASK_COMPLETED = 'task_completed',
  TASK_FAILED = 'task_failed',
  TASK_CANCELLED = 'task_cancelled',
  
  // Step events
  STEP_STARTED = 'step_started',
  STEP_COMPLETED = 'step_completed',
  STEP_FAILED = 'step_failed',
  
  // Action events
  ACTION_STARTED = 'action_started',
  ACTION_COMPLETED = 'action_completed',
  ACTION_FAILED = 'action_failed',
  
  // Agent thoughts
  AGENT_THINKING = 'agent_thinking',
  AGENT_MESSAGE = 'agent_message',
  
  // Settings
  GET_SETTINGS = 'get_settings',
  SAVE_SETTINGS = 'save_settings',
  SETTINGS_UPDATED = 'settings_updated',
}

export interface Message {
  type: MessageType;
  payload?: unknown;
  taskId?: string;
  timestamp?: number;
}

export interface TaskMessage extends Message {
  type: MessageType.NEW_TASK;
  payload: {
    task: string;
    tabId: number;
    options?: TaskOptions;
  };
}

export interface TaskOptions {
  maxSteps?: number;
  useVision?: boolean;
}

export interface StepEvent {
  stepNumber: number;
  action: string;
  description: string;
  status: 'started' | 'completed' | 'failed';
  timestamp: number;
}

export interface AgentThought {
  type: 'thinking' | 'planning' | 'acting';
  content: string;
  timestamp: number;
}

export interface TaskResult {
  success: boolean;
  message: string;
  steps: StepEvent[];
  finalAnswer?: string;
}

export interface Settings {
  groqApiKey: string;
  modelName: string;
  maxSteps: number;
  timeoutMs: number; // Overall task timeout in milliseconds
  showHighlights: boolean;
  theme: 'light' | 'dark' | 'system';
  mode: 'fast' | 'plan'; // Agent execution mode
}

// API key loaded from .env file via Vite (VITE_GROQ_API_KEY)
// Set to empty string for production builds
export const DEFAULT_SETTINGS: Settings = {
  groqApiKey: import.meta.env.VITE_GROQ_API_KEY || '',
  modelName: 'moonshotai/kimi-k2-instruct-0905',
  maxSteps: 25,
  timeoutMs: 300000, // 5 minutes default timeout
  showHighlights: true,
  theme: 'system',
  mode: 'fast', // Default to fast ReAct mode
};

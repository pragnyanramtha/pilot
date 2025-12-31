/**
 * Message types - shared between extension and sidepanel
 */

export enum MessageType {
  NEW_TASK = 'new_task',
  CANCEL_TASK = 'cancel_task',
  TASK_STATUS = 'task_status',
  TASK_STARTED = 'task_started',
  TASK_COMPLETED = 'task_completed',
  TASK_FAILED = 'task_failed',
  TASK_CANCELLED = 'task_cancelled',
  STEP_STARTED = 'step_started',
  STEP_COMPLETED = 'step_completed',
  STEP_FAILED = 'step_failed',
  ACTION_STARTED = 'action_started',
  ACTION_COMPLETED = 'action_completed',
  ACTION_FAILED = 'action_failed',
  AGENT_THINKING = 'agent_thinking',
  AGENT_MESSAGE = 'agent_message',
  GET_SETTINGS = 'get_settings',
  SAVE_SETTINGS = 'save_settings',
  SETTINGS_UPDATED = 'settings_updated',
}

export interface MessagePayload {
  step?: number;
  maxSteps?: number;
  message?: string;
  error?: string;
  task?: string;
  tabId?: number;
  mode?: string;
  success?: boolean;
  action?: string;
  thought?: string;
  result?: {
    success: boolean;
    message: string;
  };
}

export interface Message {
  type: MessageType | string;
  payload?: MessagePayload;
  taskId?: string;
  timestamp?: number;
}

export interface Settings {
  groqApiKey: string;
  modelName: string;
  maxSteps: number;
  showHighlights: boolean;
  theme: 'light' | 'dark' | 'system';
}

// API key loaded from .env file via Vite (VITE_GROQ_API_KEY)
// Set to empty string for production builds
export const DEFAULT_SETTINGS: Settings = {
  groqApiKey: import.meta.env.VITE_GROQ_API_KEY || '',
  modelName: 'moonshotai/kimi-k2-instruct-0905',
  maxSteps: 25,
  showHighlights: true,
  theme: 'system',
};

export interface ChatMessage {
  id: string;
  type: 'user' | 'agent' | 'system' | 'action';
  content: string;
  timestamp: number;
  status?: 'pending' | 'success' | 'error';
  action?: {
    name: string;
    result?: string;
  };
}

export interface TaskState {
  isRunning: boolean;
  currentStep: number;
  maxSteps: number;
  taskId: string | null;
}



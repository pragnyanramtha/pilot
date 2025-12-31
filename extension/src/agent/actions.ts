/**
 * Action schemas for the AI agent
 * Defines all possible actions the agent can take
 * Inspired by nanobrowser's comprehensive action system
 */

import { z } from 'zod';

export interface ActionSchema {
  name: string;
  description: string;
  schema: z.ZodObject<z.ZodRawShape>;
  hasIndex?: boolean; // Whether action requires element index
}

// Done action - complete the task
export const doneActionSchema: ActionSchema = {
  name: 'done',
  description: 'Complete the task and provide the final answer or result. Use when you have gathered all needed information or completed the requested action.',
  schema: z.object({
    intent: z.string().describe('Why you are completing the task'),
    answer: z.string().describe('The final answer or result of the task'),
    success: z.boolean().optional().default(true).describe('Whether the task was completed successfully'),
  }),
};

// Click element action
export const clickElementSchema: ActionSchema = {
  name: 'click_element',
  description: 'Click on an interactive element by its index number shown in the highlights',
  schema: z.object({
    intent: z.string().describe('Purpose of clicking this element'),
    index: z.number().int().describe('The index number of the element to click'),
  }),
  hasIndex: true,
};

// Input text action
export const inputTextSchema: ActionSchema = {
  name: 'input_text',
  description: 'Type text into an input field. Clears existing text before typing.',
  schema: z.object({
    intent: z.string().describe('Purpose of entering this text'),
    index: z.number().int().describe('The index number of the input element'),
    text: z.string().describe('The text to type into the input'),
    clearFirst: z.boolean().optional().default(true).describe('Clear existing text before typing'),
  }),
  hasIndex: true,
};

// Navigate action
export const navigateSchema: ActionSchema = {
  name: 'navigate',
  description: 'Navigate to a specific URL',
  schema: z.object({
    intent: z.string().describe('Purpose of navigating to this URL'),
    url: z.string().url().describe('The URL to navigate to'),
  }),
};

// Google search action
export const searchGoogleSchema: ActionSchema = {
  name: 'search_google',
  description: 'Search Google for a query',
  schema: z.object({
    intent: z.string().describe('Purpose of this search'),
    query: z.string().describe('The search query'),
  }),
};

// Scroll action
export const scrollSchema: ActionSchema = {
  name: 'scroll',
  description: 'Scroll the page up or down',
  schema: z.object({
    intent: z.string().describe('Purpose of scrolling'),
    direction: z.enum(['up', 'down']).describe('Direction to scroll'),
    amount: z.number().optional().default(500).describe('Pixels to scroll'),
  }),
};

// Scroll to text action
export const scrollToTextSchema: ActionSchema = {
  name: 'scroll_to_text',
  description: 'Scroll to find specific text on the page',
  schema: z.object({
    intent: z.string().describe('Purpose of scrolling to this text'),
    text: z.string().describe('The text to scroll to'),
  }),
};

// Go back action
export const goBackSchema: ActionSchema = {
  name: 'go_back',
  description: 'Go back to the previous page in browser history',
  schema: z.object({
    intent: z.string().describe('Purpose of going back'),
  }),
};

// Press key action
export const pressKeySchema: ActionSchema = {
  name: 'press_key',
  description: 'Press a keyboard key (Enter, Escape, Tab, etc.)',
  schema: z.object({
    intent: z.string().describe('Purpose of pressing this key'),
    key: z.string().describe('The key to press (e.g., Enter, Escape, Tab)'),
  }),
};

// Select dropdown option
export const selectOptionSchema: ActionSchema = {
  name: 'select_option',
  description: 'Select an option from a dropdown menu',
  schema: z.object({
    intent: z.string().describe('Purpose of selecting this option'),
    index: z.number().int().describe('The index of the select element'),
    value: z.string().describe('The value of the option to select'),
  }),
};

// Wait action - simple delay
export const waitSchema: ActionSchema = {
  name: 'wait',
  description: 'Wait for a specified duration (for page loads or animations)',
  schema: z.object({
    intent: z.string().describe('Purpose of waiting'),
    duration: z.number().default(2000).describe('Duration to wait in milliseconds (max 30000)'),
  }),
};

// Wait for element - wait until an element appears
export const waitForElementSchema: ActionSchema = {
  name: 'wait_for_element',
  description: 'Wait until a specific element appears on the page (useful after navigation or dynamic content loading)',
  schema: z.object({
    intent: z.string().describe('What you are waiting for'),
    selector: z.string().describe('CSS selector or text content to wait for'),
    timeout: z.number().default(10000).describe('Maximum time to wait in milliseconds'),
  }),
};

// Wait for navigation - wait for page to fully load after click/navigation
export const waitForNavigationSchema: ActionSchema = {
  name: 'wait_for_navigation',
  description: 'Wait for the page to finish loading after a navigation or click that triggers page load',
  schema: z.object({
    intent: z.string().describe('What navigation/load you are waiting for'),
    timeout: z.number().default(10000).describe('Maximum time to wait in milliseconds'),
  }),
};

// Wait for network idle - wait until no network requests for a period
export const waitForNetworkIdleSchema: ActionSchema = {
  name: 'wait_for_network_idle',
  description: 'Wait until the page has no active network requests (useful for SPAs and AJAX-heavy pages)',
  schema: z.object({
    intent: z.string().describe('Why you need to wait for network to settle'),
    timeout: z.number().default(10000).describe('Maximum time to wait in milliseconds'),
    idleTime: z.number().default(500).describe('How long network must be idle (ms)'),
  }),
};

// Extract content action - for reading page content
export const extractContentSchema: ActionSchema = {
  name: 'extract_content',
  description: 'Extract and read text content from the current page. Use this to gather information before completing a task.',
  schema: z.object({
    intent: z.string().describe('What information you are looking for'),
  }),
};

// ========== NEW ADVANCED ACTIONS (inspired by nanobrowser) ==========

// Tab management
export const openTabSchema: ActionSchema = {
  name: 'open_tab',
  description: 'Open a new browser tab with the specified URL',
  schema: z.object({
    intent: z.string().describe('Purpose of opening this tab'),
    url: z.string().describe('URL to open in the new tab'),
  }),
};

export const switchTabSchema: ActionSchema = {
  name: 'switch_tab',
  description: 'Switch to a different browser tab by its index (0-based)',
  schema: z.object({
    intent: z.string().describe('Purpose of switching tabs'),
    tabIndex: z.number().int().describe('Index of the tab to switch to (0 is first tab)'),
  }),
};

export const closeTabSchema: ActionSchema = {
  name: 'close_tab',
  description: 'Close the current tab and switch to another',
  schema: z.object({
    intent: z.string().describe('Purpose of closing this tab'),
  }),
};

// Advanced scrolling
export const scrollToPercentSchema: ActionSchema = {
  name: 'scroll_to_percent',
  description: 'Scroll to a specific percentage of the page (0 = top, 100 = bottom)',
  schema: z.object({
    intent: z.string().describe('Purpose of scrolling'),
    percent: z.number().min(0).max(100).describe('Percentage of page to scroll to'),
  }),
};

// Send keyboard shortcuts
export const sendKeysSchema: ActionSchema = {
  name: 'send_keys',
  description: 'Send keyboard shortcuts (Ctrl+A, Ctrl+C, Ctrl+V, etc.)',
  schema: z.object({
    intent: z.string().describe('Purpose of this keyboard action'),
    keys: z.string().describe('Keys to send (e.g., "Ctrl+a", "Ctrl+c", "Enter", "Escape")'),
  }),
};

// Hover over element (for dropdowns that need hover)
export const hoverElementSchema: ActionSchema = {
  name: 'hover_element',
  description: 'Hover over an element to reveal dropdown menus or tooltips',
  schema: z.object({
    intent: z.string().describe('Purpose of hovering'),
    index: z.number().int().describe('Index of element to hover over'),
  }),
  hasIndex: true,
};

// Get dropdown options before selecting
export const getDropdownOptionsSchema: ActionSchema = {
  name: 'get_dropdown_options',
  description: 'Get all available options from a dropdown/select element',
  schema: z.object({
    intent: z.string().describe('Purpose of getting options'),
    index: z.number().int().describe('Index of the select element'),
  }),
  hasIndex: true,
};

// Cache content for multi-page research
export const cacheContentSchema: ActionSchema = {
  name: 'cache_content',
  description: 'Cache important content for later use. Use when collecting information across multiple pages.',
  schema: z.object({
    intent: z.string().describe('What you are caching'),
    content: z.string().describe('The content to cache'),
    key: z.string().optional().describe('Optional key to identify this cached content'),
  }),
};

// Focus on element (for inputs that need explicit focus)
export const focusElementSchema: ActionSchema = {
  name: 'focus_element',
  description: 'Focus on an input element before typing',
  schema: z.object({
    intent: z.string().describe('Purpose of focusing'),
    index: z.number().int().describe('Index of element to focus'),
  }),
  hasIndex: true,
};

// All available actions
export const ALL_ACTIONS: ActionSchema[] = [
  doneActionSchema,
  clickElementSchema,
  inputTextSchema,
  navigateSchema,
  searchGoogleSchema,
  scrollSchema,
  scrollToTextSchema,
  scrollToPercentSchema,
  goBackSchema,
  pressKeySchema,
  sendKeysSchema,
  selectOptionSchema,
  getDropdownOptionsSchema,
  hoverElementSchema,
  focusElementSchema,
  waitSchema,
  waitForElementSchema,
  waitForNavigationSchema,
  waitForNetworkIdleSchema,
  extractContentSchema,
  cacheContentSchema,
  openTabSchema,
  switchTabSchema,
  closeTabSchema,
];

// Create combined action schema for structured output
export const createActionOutputSchema = () => {
  return z.object({
    thought: z.string().describe('Your reasoning about what to do next'),
    action: z.object({
      name: z.enum([
        'done',
        'click_element',
        'input_text',
        'navigate',
        'search_google',
        'scroll',
        'scroll_to_text',
        'scroll_to_percent',
        'go_back',
        'press_key',
        'send_keys',
        'select_option',
        'get_dropdown_options',
        'hover_element',
        'focus_element',
        'wait',
        'wait_for_element',
        'wait_for_navigation',
        'wait_for_network_idle',
        'extract_content',
        'cache_content',
        'open_tab',
        'switch_tab',
        'close_tab',
      ]).describe('The action to perform'),
      params: z.record(z.unknown()).describe('Parameters for the action'),
    }),
  });
};

export type ActionOutput = z.infer<ReturnType<typeof createActionOutputSchema>>;

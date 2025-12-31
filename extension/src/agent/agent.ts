/**
 * AI Agent - Orchestrates browser automation using Groq LLM
 */

import { ChatGroq } from '@langchain/groq';
import { HumanMessage, SystemMessage, AIMessage } from '@langchain/core/messages';
import { BrowserPage } from '../browser';
import type { DomTreeResult, ActionResult, Settings, MessageType } from '../types';
import { SYSTEM_PROMPT, createUserPrompt, formatElementsForPrompt } from './prompts';
import type { ActionOutput } from './actions';
import { logger } from '../utils';

export interface AgentOptions {
  maxSteps: number;
  timeoutMs: number; // Overall task timeout in milliseconds
  showHighlights: boolean;
  onEvent: (type: string, data: any) => void;
}

export interface AgentContext {
  task: string;
  tabId: number;
  page: BrowserPage;
  domTree: DomTreeResult | null;
  previousActions: string[];
  stepCount: number;
  startTime: number; // Task start timestamp for timeout tracking
  abortController: AbortController;
  extractedContent?: string; // Content extracted from page
  cachedContent?: Record<string, string>; // User-cached content for memory
}

export class Agent {
  private llm: ChatGroq;
  private options: AgentOptions;

  constructor(apiKey: string, modelName: string, options: AgentOptions) {
    logger.agent('Initializing agent with model:', modelName);
    this.llm = new ChatGroq({
      apiKey,
      model: modelName,
      temperature: 0.1,
      maxTokens: 2048,
    });
    this.options = options;
  }

  /**
   * Execute a task on the given tab
   */
  async execute(task: string, tabId: number): Promise<{ success: boolean; message: string }> {
    logger.agent('Starting task execution:', task.substring(0, 80));
    const page = new BrowserPage(tabId);
    const abortController = new AbortController();
    const startTime = Date.now();

    // Set up timeout timer
    const timeoutId = setTimeout(() => {
      logger.warn(`⏰ Task timeout reached (${this.options.timeoutMs}ms)`);
      abortController.abort();
    }, this.options.timeoutMs);

    const context: AgentContext = {
      task,
      tabId,
      page,
      domTree: null,
      previousActions: [],
      stepCount: 0,
      startTime,
      abortController,
      extractedContent: undefined,
    };

    try {
      this.emit('task_started', { task, tabId, timeoutMs: this.options.timeoutMs });

      // Main execution loop
      for (let step = 0; step < this.options.maxSteps; step++) {
        // Check if aborted (cancelled or timeout)
        if (abortController.signal.aborted) {
          const elapsed = Date.now() - startTime;
          if (elapsed >= this.options.timeoutMs) {
            throw new Error(`Task timed out after ${Math.round(elapsed / 1000)}s`);
          }
          throw new Error('Task cancelled');
        }

        // Check remaining time and warn if low
        const elapsed = Date.now() - startTime;
        const remaining = this.options.timeoutMs - elapsed;
        if (remaining < 30000 && remaining > 0) {
          logger.warn(`⚠️ Only ${Math.round(remaining / 1000)}s remaining before timeout`);
        }

        context.stepCount = step + 1;
        logger.agent(`📍 Step ${step + 1}/${this.options.maxSteps}`);
        this.emit('step_started', { step: step + 1, maxSteps: this.options.maxSteps });

        // Get current page state
        logger.browser('Building DOM tree...');
        context.domTree = await page.buildDomTree(this.options.showHighlights);
        const pageInfo = await page.getPageInfo();
        logger.browser('Page:', pageInfo.title, `(${context.domTree?.elements?.length || 0} elements)`);

        // Generate action from LLM
        logger.agent('🧠 Thinking...');
        logger.time('LLM response');
        const action = await this.think(context, pageInfo);
        logger.timeEnd('LLM response');

        if (!action) {
          logger.error('Failed to get action from LLM');
          throw new Error('Failed to get action from AI');
        }

        logger.agent('💭 Thought:', action.thought.substring(0, 100));
        logger.action(`Action: ${action.action.name}`, action.action.params);
        this.emit('agent_thinking', { thought: action.thought });

        // Check if done
        if (action.action.name === 'done') {
          clearTimeout(timeoutId); // Clear timeout on successful completion
          logger.agent('✅ Task completed!');
          logger.info('Answer:', (action.action.params.answer as string).substring(0, 150));
          await page.clearHighlights();
          this.emit('task_completed', {
            success: true,
            message: action.action.params.answer as string,
            steps: context.stepCount,
          });
          return {
            success: true,
            message: action.action.params.answer as string,
          };
        }

        // Execute action
        logger.action(`⚡ Executing: ${action.action.name}`);
        const result = await this.executeAction(context, action);
        logger.action(`Result: ${result.success ? '✅' : '❌'}`, result.message.substring(0, 80));
        
        context.previousActions.push(
          `${action.action.name}: ${action.thought} → ${result.success ? 'Success' : 'Failed'}: ${result.message}`
        );

        this.emit('action_completed', {
          action: action.action.name,
          result,
          step: step + 1,
        });

        // Small delay between actions
        await this.delay(500);
      }

      // Max steps reached
      clearTimeout(timeoutId); // Clear timeout
      logger.warn('⚠️ Max steps reached without completing task');
      await page.clearHighlights();
      this.emit('task_completed', {
        success: false,
        message: 'Maximum steps reached without completing task',
        steps: context.stepCount,
      });

      return {
        success: false,
        message: 'Maximum steps reached without completing task',
      };
    } catch (error) {
      clearTimeout(timeoutId); // Clear timeout on error
      await page.clearHighlights();
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Task failed with error:', errorMessage);
      
      this.emit('task_failed', { error: errorMessage });
      
      return {
        success: false,
        message: errorMessage,
      };
    }
  }

  /**
   * Get next action from LLM
   */
  private async think(
    context: AgentContext,
    pageInfo: { url: string; title: string }
  ): Promise<ActionOutput | null> {
    const elementsText = formatElementsForPrompt(context.domTree?.elements || []);
    
    const userPrompt = createUserPrompt(
      context.task,
      pageInfo.url,
      pageInfo.title,
      elementsText,
      context.previousActions,
      context.extractedContent
    );

    const messages = [
      new SystemMessage(SYSTEM_PROMPT),
      new HumanMessage(userPrompt),
    ];

    try {
      const response = await this.llm.invoke(messages);
      const content = response.content as string;

      // Parse JSON from response
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        console.error('No JSON found in response:', content);
        return null;
      }

      const parsed = JSON.parse(jsonMatch[0]) as ActionOutput;
      return parsed;
    } catch (error) {
      console.error('Failed to get action from LLM:', error);
      return null;
    }
  }

  /**
   * Execute a browser action
   */
  private async executeAction(context: AgentContext, action: ActionOutput): Promise<ActionResult> {
    const { name, params } = action.action;
    const { page, domTree } = context;

    this.emit('action_started', { action: name, params });

    switch (name) {
      case 'click_element':
        return page.clickElement(params.index as number, domTree!);

      case 'input_text':
        return page.inputText(
          params.index as number,
          params.text as string,
          domTree!
        );

      case 'navigate':
        return page.navigate(params.url as string);

      case 'search_google':
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(params.query as string)}`;
        return page.navigate(searchUrl);

      case 'scroll':
        return page.scroll(
          params.direction as 'up' | 'down',
          params.amount as number
        );

      case 'scroll_to_text':
        return page.scrollToText(params.text as string);

      case 'scroll_to_percent':
        return page.scrollToPercent(params.percent as number);

      case 'go_back':
        return page.goBack();

      case 'press_key':
        return page.pressKey(params.key as string);

      case 'send_keys':
        return page.sendKeys(params.keys as string);

      case 'select_option':
        return page.selectOption(
          params.index as number,
          params.value as string,
          domTree!
        );

      case 'get_dropdown_options':
        return page.getDropdownOptions(params.index as number, domTree!);

      case 'hover_element':
        return page.hoverElement(params.index as number, domTree!);

      case 'focus_element':
        return page.focusElement(params.index as number, domTree!);

      case 'wait':
        const waitDuration = Math.min(params.duration as number || 2000, 30000); // Cap at 30s
        await this.delay(waitDuration);
        return { success: true, message: `Waited ${waitDuration}ms` };

      case 'wait_for_element':
        return page.waitForElement(
          params.selector as string,
          params.timeout as number || 10000
        );

      case 'wait_for_navigation':
        return page.waitForNavigation(params.timeout as number || 10000);

      case 'wait_for_network_idle':
        return page.waitForNetworkIdle(
          params.timeout as number || 10000,
          params.idleTime as number || 500
        );

      case 'extract_content':
        const extractResult = await page.extractContent();
        if (extractResult.success && extractResult.message) {
          context.extractedContent = extractResult.message;
        }
        return extractResult;

      case 'cache_content':
        // Store content in agent's memory for later use
        if (!context.cachedContent) {
          context.cachedContent = {};
        }
        context.cachedContent[params.key as string] = params.content as string;
        return { 
          success: true, 
          message: `Cached content under key: ${params.key}` 
        };

      case 'open_tab':
        return page.openTab(params.url as string);

      case 'switch_tab':
        return page.switchTab(params.tabIndex as number);

      case 'close_tab':
        return page.closeTab();

      default:
        return { success: false, message: `Unknown action: ${name}` };
    }
  }

  /**
   * Emit event to the UI
   */
  private emit(type: string, data: any) {
    this.options.onEvent(type, data);
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Cancel the current task
   */
  cancel() {
    // This would be called from outside to abort
  }
}

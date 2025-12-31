/**
 * AI Agent - Orchestrates browser automation using Groq LLM
 * Supports two modes:
 * - 'fast': ReAct loop (observe → decide → act → repeat)
 * - 'plan': Create execution plan first, then run deterministically
 */

import { ChatGroq } from '@langchain/groq';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { BrowserPage } from '../browser';
import type { DomTreeResult, ActionResult } from '../types';
import { SYSTEM_PROMPT, FAST_MODE_SYSTEM_PROMPT, createUserPrompt, createFastModePrompt, formatElementsForPrompt } from './prompts';
import type { ActionOutput } from './actions';
import { logger } from '../utils';
import { perception } from './perception';
import { Planner, formatPlanForDisplay, estimatePlanDuration } from './planner';
import type { 
  AgentMode, 
  ExecutionPlan, 
  PlanStep, 
  PlanExecutionState,
  PerceptionResult,
  ActionRecord,
} from './types';

export type AgentEventType = 
  | 'task_started'
  | 'task_completed'
  | 'task_failed'
  | 'step_started'
  | 'step_completed'
  | 'action_started'
  | 'action_completed'
  | 'agent_thinking'
  | 'planning_started'
  | 'plan_created'
  | 'plan_step_started'
  | 'plan_step_completed'
  | 'plan_step_failed'
  | 'plan_step_skipped';

export interface AgentEventData {
  task?: string;
  tabId?: number;
  mode?: AgentMode;
  timeoutMs?: number;
  success?: boolean;
  message?: string;
  steps?: number;
  step?: number | PlanStep;
  maxSteps?: number;
  action?: string;
  params?: Record<string, unknown>;
  result?: ActionResult;
  thought?: string;
  error?: string;
  pageType?: string;
  elementCount?: number;
  plan?: ExecutionPlan;
  displayText?: string;
  estimatedTimeMs?: number;
  stepCount?: number;
  planState?: PlanExecutionState;
  reason?: string;
}

export interface AgentOptions {
  maxSteps: number;
  timeoutMs: number;
  showHighlights: boolean;
  mode: AgentMode;
  onEvent: (type: AgentEventType, data: AgentEventData) => void;
}

export interface AgentContext {
  task: string;
  tabId: number;
  page: BrowserPage;
  domTree: DomTreeResult | null;
  perception: PerceptionResult | null;
  previousActions: string[];
  actionRecords: ActionRecord[];
  stepCount: number;
  startTime: number;
  abortController: AbortController;
  extractedContent?: string;
  cachedContent?: Record<string, string>;
  // Plan mode
  plan?: ExecutionPlan;
  planState?: PlanExecutionState;
}

export class Agent {
  private llm: ChatGroq;
  private options: AgentOptions;
  private planner: Planner;
  private apiKey: string;
  private modelName: string;

  constructor(apiKey: string, modelName: string, options: AgentOptions) {
    logger.agent('Initializing agent with model:', modelName, 'mode:', options.mode);
    this.apiKey = apiKey;
    this.modelName = modelName;
    this.llm = new ChatGroq({
      apiKey,
      model: modelName,
      temperature: 0.1,
      maxTokens: 2048,
    });
    this.options = options;
    this.planner = new Planner(apiKey, modelName);
  }

  /**
   * Execute a task on the given tab
   */
  async execute(task: string, tabId: number): Promise<{ success: boolean; message: string }> {
    if (this.options.mode === 'plan') {
      return this.executePlanMode(task, tabId);
    }
    return this.executeFastMode(task, tabId);
  }

  /**
   * FAST MODE: ReAct loop with token-optimized perception
   */
  private async executeFastMode(task: string, tabId: number): Promise<{ success: boolean; message: string }> {
    logger.agent('🚀 Starting FAST mode:', task.substring(0, 80));
    const page = new BrowserPage(tabId);
    const abortController = new AbortController();
    const startTime = Date.now();

    const timeoutId = setTimeout(() => {
      logger.warn(`⏰ Task timeout reached (${this.options.timeoutMs}ms)`);
      abortController.abort();
    }, this.options.timeoutMs);

    const context: AgentContext = {
      task,
      tabId,
      page,
      domTree: null,
      perception: null,
      previousActions: [],
      actionRecords: [],
      stepCount: 0,
      startTime,
      abortController,
      extractedContent: undefined,
    };

    try {
      this.emit('task_started', { task, tabId, mode: 'fast', timeoutMs: this.options.timeoutMs });

      for (let step = 0; step < this.options.maxSteps; step++) {
        if (abortController.signal.aborted) {
          const elapsed = Date.now() - startTime;
          if (elapsed >= this.options.timeoutMs) {
            throw new Error(`Task timed out after ${Math.round(elapsed / 1000)}s`);
          }
          throw new Error('Task cancelled');
        }

        const elapsed = Date.now() - startTime;
        const remaining = this.options.timeoutMs - elapsed;
        if (remaining < 30000 && remaining > 0) {
          logger.warn(`⚠️ Only ${Math.round(remaining / 1000)}s remaining`);
        }

        context.stepCount = step + 1;
        logger.agent(`📍 Step ${step + 1}/${this.options.maxSteps}`);
        this.emit('step_started', { step: step + 1, maxSteps: this.options.maxSteps });

        // OBSERVE: Get DOM and create compressed perception
        logger.browser('Building perception...');
        context.domTree = await page.buildDomTree(this.options.showHighlights);
        context.perception = await perception.perceive(context.domTree, task);
        
        const pageInfo = await page.getPageInfo();
        logger.browser(
          'Page:', context.perception.summary.type, 
          `(${context.perception.elements.length} elements, ~${context.perception.tokenEstimate} tokens)`
        );

        // DECIDE: LLM picks action using compressed perception
        logger.agent('🧠 Thinking...');
        logger.time('LLM response');
        const action = await this.thinkFast(context, pageInfo);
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
          clearTimeout(timeoutId);
          logger.agent('✅ Task completed!');
          const answer = action.action.params.answer as string;
          logger.info('Answer:', answer.substring(0, 150));
          await page.clearHighlights();
          this.emit('task_completed', {
            success: true,
            message: answer,
            steps: context.stepCount,
            mode: 'fast',
          });
          return { success: true, message: answer };
        }

        // ACT: Execute action
        logger.action(`⚡ Executing: ${action.action.name}`);
        const actionStart = Date.now();
        const result = await this.executeAction(context, action);
        const actionDuration = Date.now() - actionStart;
        
        logger.action(`Result: ${result.success ? '✅' : '❌'}`, result.message.substring(0, 80));
        
        // Record action
        const record: ActionRecord = {
          stepNumber: step + 1,
          timestamp: Date.now(),
          action: action.action.name,
          params: action.action.params as Record<string, unknown>,
          intent: action.thought,
          result: result.success ? 'success' : 'failed',
          message: result.message,
          durationMs: actionDuration,
        };
        context.actionRecords.push(record);
        context.previousActions.push(
          `${action.action.name}: ${action.thought} → ${result.success ? 'Success' : 'Failed'}: ${result.message}`
        );

        this.emit('action_completed', { action: action.action.name, result, step: step + 1 });

        await this.delay(500);
      }

      // Max steps reached
      clearTimeout(timeoutId);
      logger.warn('⚠️ Max steps reached');
      await page.clearHighlights();
      this.emit('task_completed', {
        success: false,
        message: 'Maximum steps reached without completing task',
        steps: context.stepCount,
        mode: 'fast',
      });
      return { success: false, message: 'Maximum steps reached without completing task' };

    } catch (error) {
      clearTimeout(timeoutId);
      await page.clearHighlights();
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Task failed:', errorMessage);
      this.emit('task_failed', { error: errorMessage, mode: 'fast' });
      return { success: false, message: errorMessage };
    }
  }

  /**
   * PLAN MODE: Create execution plan, then run deterministically
   */
  private async executePlanMode(task: string, tabId: number): Promise<{ success: boolean; message: string }> {
    logger.agent('📋 Starting PLAN mode:', task.substring(0, 80));
    const page = new BrowserPage(tabId);
    const abortController = new AbortController();

    const timeoutId = setTimeout(() => {
      logger.warn(`⏰ Task timeout reached (${this.options.timeoutMs}ms)`);
      abortController.abort();
    }, this.options.timeoutMs);

    try {
      this.emit('task_started', { task, tabId, mode: 'plan', timeoutMs: this.options.timeoutMs });

      // PHASE 1: Get initial perception
      logger.browser('Building initial perception...');
      const domTree = await page.buildDomTree(this.options.showHighlights);
      let perceptionResult = await perception.perceive(domTree, task);
      
      this.emit('planning_started', { 
        pageType: perceptionResult.summary.type,
        elementCount: perceptionResult.elements.length,
      });

      // PHASE 2: Create plan
      logger.agent('📋 Creating execution plan...');
      const plan = await this.planner.createPlan(
        task,
        perceptionResult.summary,
        perceptionResult.elements
      );

      // Validate plan
      const elementIds = perceptionResult.elements.map(e => e.id);
      const validation = this.planner.validatePlan(plan, elementIds);
      
      if (!validation.valid) {
        logger.error('Plan validation failed:', validation.errors);
        throw new Error(`Invalid plan: ${validation.errors.join(', ')}`);
      }

      if (validation.warnings.length > 0) {
        logger.warn('Plan warnings:', validation.warnings);
      }

      // Emit plan for UI
      const estimatedTime = estimatePlanDuration(plan);
      this.emit('plan_created', {
        plan,
        displayText: formatPlanForDisplay(plan),
        estimatedTimeMs: estimatedTime,
        stepCount: plan.steps.length,
      });

      // PHASE 3: Execute plan
      logger.agent('⚡ Executing plan...');
      const planState: PlanExecutionState = {
        planId: plan.id,
        currentStepIndex: 0,
        completedSteps: [],
        failedSteps: [],
        skippedSteps: [],
        status: 'running',
        startedAt: Date.now(),
      };

      for (const step of plan.steps) {
        if (abortController.signal.aborted) {
          throw new Error('Task cancelled');
        }

        planState.currentStepIndex = step.order;
        logger.agent(`📍 Executing step ${step.order}/${plan.steps.length}: ${step.action}`);
        this.emit('plan_step_started', { step, planState });

        // Check condition if present
        if (step.condition) {
          const pageInfo = await page.getPageInfo();
          const currentPerception = await perception.perceive(
            await page.buildDomTree(false), 
            task
          );
          const conditionMet = await this.planner.checkCondition(
            step.condition,
            pageInfo.url,
            '',
            currentPerception.elements.map(e => e.id)
          );

          if (!conditionMet) {
            logger.agent(`Condition not met for step ${step.id}, skipping`);
            planState.skippedSteps.push(step.id);
            this.emit('plan_step_skipped', { step, reason: 'condition not met' });
            continue;
          }
        }

        // Execute step
        let result: ActionResult;
        let retries = 0;
        const maxRetries = step.maxRetries || 1;

        do {
          result = await this.executePlanStep(page, step, perceptionResult);
          
          if (!result.success && step.onFailure === 'retry' && retries < maxRetries) {
            retries++;
            logger.warn(`Step failed, retrying (${retries}/${maxRetries})...`);
            await this.delay(1000);
            
            // Refresh perception for retry
            const freshDom = await page.buildDomTree(this.options.showHighlights);
            perceptionResult = await perception.perceive(freshDom, task);
          } else {
            break;
          }
        } while (retries <= maxRetries);

        // Handle result
        if (result.success) {
          planState.completedSteps.push(step.id);
          this.emit('plan_step_completed', { step, result });
        } else {
          planState.failedSteps.push(step.id);
          this.emit('plan_step_failed', { step, result });

          if (step.onFailure === 'abort') {
            throw new Error(`Critical step failed: ${step.intent} - ${result.message}`);
          }
        }

        // Wait after step if specified
        if (step.waitAfter) {
          await this.delay(step.waitAfter);
        }
      }

      // Plan completed
      clearTimeout(timeoutId);
      planState.status = 'completed';
      
      const successMessage = `Plan executed: ${planState.completedSteps.length}/${plan.steps.length} steps completed`;
      logger.agent('✅ Plan completed!', successMessage);
      await page.clearHighlights();
      
      this.emit('task_completed', {
        success: true,
        message: successMessage,
        steps: plan.steps.length,
        mode: 'plan',
        planState,
      });

      return { success: true, message: successMessage };

    } catch (error) {
      clearTimeout(timeoutId);
      await page.clearHighlights();
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Plan execution failed:', errorMessage);
      this.emit('task_failed', { error: errorMessage, mode: 'plan' });
      return { success: false, message: errorMessage };
    }
  }

  /**
   * Execute a single plan step
   */
  private async executePlanStep(
    page: BrowserPage, 
    step: PlanStep,
    perceptionResult: PerceptionResult
  ): Promise<ActionResult> {
    const { action, params } = step;

    // Map element IDs to actual indices
    if (params.elementId) {
      const elementId = params.elementId as string;
      const element = perceptionResult.elements.find(e => e.id === elementId);
      if (!element) {
        return { success: false, message: `Element ${elementId} not found` };
      }
      // Map to index for existing action handlers
      params.index = element.rect.y; // Use position for now, will need to map properly
    }

    // Reuse existing action execution logic
    const mockAction: ActionOutput = {
      thought: step.intent,
      action: { name: action as ActionOutput['action']['name'], params },
    };

    const mockContext: AgentContext = {
      task: '',
      tabId: page['tabId'],
      page,
      domTree: null,
      perception: perceptionResult,
      previousActions: [],
      actionRecords: [],
      stepCount: 0,
      startTime: Date.now(),
      abortController: new AbortController(),
    };

    // Build a minimal domTree for compatibility
    const mapTagToType = (tag: string): 'button' | 'link' | 'input' | 'select' | 'other' => {
      const tagLower = tag.toLowerCase();
      if (tagLower === 'button') return 'button';
      if (tagLower === 'a') return 'link';
      if (tagLower === 'input' || tagLower === 'textarea') return 'input';
      if (tagLower === 'select') return 'select';
      return 'other';
    };

    mockContext.domTree = {
      url: perceptionResult.summary.url,
      title: perceptionResult.summary.title,
      elements: perceptionResult.elements.map((el, idx) => ({
        index: idx,
        tagName: el.tag.toUpperCase(),
        type: mapTagToType(el.tag),
        text: el.text,
        xpath: '', // Would need to look up from perception
        attributes: {
          id: null,
          class: null,
          href: el.href || null,
          type: el.type || null,
          name: null,
          value: null,
          placeholder: el.placeholder || null,
          role: el.role || null,
        },
        rect: el.rect,
        isInViewport: true,
      })),
      timestamp: Date.now(),
    };

    return this.executeAction(mockContext, mockAction);
  }

  /**
   * Think using compressed perception (Fast mode)
   */
  private async thinkFast(
    context: AgentContext,
    _pageInfo: { url: string; title: string }
  ): Promise<ActionOutput | null> {
    // Use perception for token-efficient prompt
    const perceptionText = perception.formatForPrompt(context.perception!);
    
    const userPrompt = createFastModePrompt(
      context.task,
      perceptionText,
      context.previousActions,
      context.stepCount
    );

    const messages = [
      new SystemMessage(FAST_MODE_SYSTEM_PROMPT),
      new HumanMessage(userPrompt),
    ];

    try {
      const response = await this.llm.invoke(messages);
      const content = response.content as string;

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        console.error('No JSON found in response:', content);
        return null;
      }

      return JSON.parse(jsonMatch[0]) as ActionOutput;
    } catch (error) {
      console.error('Failed to get action from LLM:', error);
      return null;
    }
  }

  /**
   * Original think method (kept for compatibility)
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

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        console.error('No JSON found in response:', content);
        return null;
      }

      return JSON.parse(jsonMatch[0]) as ActionOutput;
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

      case 'search_google': {
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(params.query as string)}`;
        return page.navigate(searchUrl);
      }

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

      case 'wait': {
        const waitDuration = Math.min(params.duration as number || 2000, 30000); // Cap at 30s
        await this.delay(waitDuration);
        return { success: true, message: `Waited ${waitDuration}ms` };
      }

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

      case 'extract_content': {
        const extractResult = await page.extractContent();
        if (extractResult.success && extractResult.message) {
          context.extractedContent = extractResult.message;
        }
        return extractResult;
      }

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
  private emit(type: AgentEventType, data: AgentEventData) {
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

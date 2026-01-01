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

        if (!action || !action.action || !action.action.name) {
          logger.error('Failed to get valid action from LLM');
          // Try to continue with next step instead of failing immediately
          if (step < this.options.maxSteps - 1) {
            logger.warn('Retrying on next step...');
            context.previousActions.push('AI response was invalid, retrying...');
            await this.delay(1000);
            continue;
          }
          throw new Error('AI failed to provide a valid response. Please try again or rephrase your task.');
        }

        const thought = action.thought || 'Processing...';
        const actionName = action.action.name;
        const actionParams = action.action.params || {};

        logger.agent('💭 Thought:', thought.substring(0, 100));
        logger.action(`Action: ${actionName}`, actionParams);
        this.emit('agent_thinking', { thought });

        // Check if done
        if (actionName === 'done') {
          clearTimeout(timeoutId);
          logger.agent('✅ Task completed!');
          const answer = (actionParams['answer'] as string) || 'Task completed';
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
        logger.action(`⚡ Executing: ${actionName}`);
        const actionStart = Date.now();
        
        let result: ActionResult;
        try {
          result = await this.executeAction(context, action);
        } catch (execError) {
          const execErrorMsg = execError instanceof Error ? execError.message : String(execError);
          logger.error(`Action execution error: ${execErrorMsg}`);
          result = { success: false, message: `Action failed: ${execErrorMsg}` };
        }
        
        const actionDuration = Date.now() - actionStart;
        
        const resultMessage = result.message || (result.success ? 'Success' : 'Failed');
        logger.action(`Result: ${result.success ? '✅' : '❌'}`, resultMessage.substring(0, 80));
        
        // Record action
        const record: ActionRecord = {
          stepNumber: step + 1,
          timestamp: Date.now(),
          action: actionName,
          params: actionParams as Record<string, unknown>,
          intent: thought,
          result: result.success ? 'success' : 'failed',
          message: resultMessage,
          durationMs: actionDuration,
        };
        context.actionRecords.push(record);
        context.previousActions.push(
          `${actionName}: ${thought} → ${result.success ? 'Success' : 'Failed'}: ${resultMessage}`
        );

        this.emit('action_completed', { action: actionName, result, step: step + 1 });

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
    if (params['elementId']) {
      const elementId = params['elementId'] as string;
      const element = perceptionResult.elements.find(e => e.id === elementId);
      if (!element) {
        return { success: false, message: `Element ${elementId} not found` };
      }
      // Map to index for existing action handlers
      params['index'] = element.rect.y; // Use position for now, will need to map properly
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

      if (!content || typeof content !== 'string') {
        logger.error('Empty or invalid response from LLM');
        return null;
      }

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        logger.error('No JSON found in response:', content.substring(0, 200));
        return null;
      }

      const parsed = JSON.parse(jsonMatch[0]) as ActionOutput;
      
      // Validate the parsed action has required fields
      if (!parsed || !parsed.action || !parsed.action.name) {
        logger.error('Invalid action structure in LLM response:', parsed);
        return null;
      }

      // Ensure params exists
      if (!parsed.action.params) {
        parsed.action.params = {};
      }

      // Ensure thought exists
      if (!parsed.thought) {
        parsed.thought = 'Processing...';
      }

      return parsed;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Failed to get action from LLM:', errorMessage);
      
      // Check for specific error types
      if (errorMessage.includes('rate limit') || errorMessage.includes('429')) {
        logger.warn('Rate limit hit, may need to wait');
      } else if (errorMessage.includes('API key') || errorMessage.includes('401')) {
        logger.error('API key issue detected');
      }
      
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
   * Resolve element index from perception ID to actual DOM index
   * The LLM uses indices like 0, 1, 2 which correspond to e0, e1, e2 in perception
   * We need to map these to the actual DOM tree indices
   */
  private resolveElementIndex(perceptionIndex: number, context: AgentContext): number | null {
    if (!context.perception) {
      return perceptionIndex; // Fallback to direct index if no perception
    }

    const elementId = `e${perceptionIndex}`;
    const selector = context.perception.elementMap.byId.get(elementId);
    
    if (selector) {
      return selector.index;
    }

    // If not found in map, try direct index as fallback
    logger.warn(`Element ${elementId} not found in perception map, using direct index`);
    return perceptionIndex;
  }

  /**
   * Execute a browser action
   */
  private async executeAction(context: AgentContext, action: ActionOutput): Promise<ActionResult> {
    const { name, params } = action.action;
    const { page, domTree } = context;

    // Validate action has required fields
    if (!name) {
      return { success: false, message: 'Invalid action: missing action name' };
    }

    const safeParams = params || {};

    this.emit('action_started', { action: name, params: safeParams });

    try {
      switch (name) {
        case 'click_element': {
          const perceptionIndex = safeParams['index'] as number;
          if (typeof perceptionIndex !== 'number' || !domTree) {
            return { success: false, message: 'Invalid click: missing element index or DOM tree' };
          }
          const domIndex = this.resolveElementIndex(perceptionIndex, context);
          if (domIndex === null) {
            return { success: false, message: `Element e${perceptionIndex} not found` };
          }
          return page.clickElement(domIndex, domTree);
        }

        case 'input_text': {
          const perceptionIndex = safeParams['index'] as number;
          const text = safeParams['text'] as string;
          if (typeof perceptionIndex !== 'number' || typeof text !== 'string' || !domTree) {
            return { success: false, message: 'Invalid input: missing index, text, or DOM tree' };
          }
          const domIndex = this.resolveElementIndex(perceptionIndex, context);
          if (domIndex === null) {
            return { success: false, message: `Element e${perceptionIndex} not found` };
          }
          return page.inputText(domIndex, text, domTree);
        }

        case 'navigate': {
          const url = safeParams['url'] as string;
          if (!url) {
            return { success: false, message: 'Invalid navigate: missing URL' };
          }
          return page.navigate(url);
        }

        case 'search_google': {
          const query = safeParams['query'] as string;
          if (!query) {
            return { success: false, message: 'Invalid search: missing query' };
          }
          const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
          return page.navigate(searchUrl);
        }

        case 'scroll':
          return page.scroll(
            (safeParams['direction'] as 'up' | 'down') || 'down',
            (safeParams['amount'] as number) || 500
          );

        case 'scroll_to_text': {
          const text = safeParams['text'] as string;
          if (!text) {
            return { success: false, message: 'Invalid scroll_to_text: missing text' };
          }
          return page.scrollToText(text);
        }

        case 'scroll_to_percent':
          return page.scrollToPercent((safeParams['percent'] as number) || 50);

        case 'go_back':
          return page.goBack();

        case 'press_key': {
          const key = safeParams['key'] as string;
          if (!key) {
            return { success: false, message: 'Invalid press_key: missing key' };
          }
          return page.pressKey(key);
        }

        case 'send_keys': {
          const keys = safeParams['keys'] as string;
          if (!keys) {
            return { success: false, message: 'Invalid send_keys: missing keys' };
          }
          return page.sendKeys(keys);
        }

        case 'select_option': {
          const perceptionIndex = safeParams['index'] as number;
          const value = safeParams['value'] as string;
          if (typeof perceptionIndex !== 'number' || !value || !domTree) {
            return { success: false, message: 'Invalid select: missing index, value, or DOM tree' };
          }
          const domIndex = this.resolveElementIndex(perceptionIndex, context);
          if (domIndex === null) {
            return { success: false, message: `Element e${perceptionIndex} not found` };
          }
          return page.selectOption(domIndex, value, domTree);
        }

        case 'get_dropdown_options': {
          const perceptionIndex = safeParams['index'] as number;
          if (typeof perceptionIndex !== 'number' || !domTree) {
            return { success: false, message: 'Invalid get_dropdown_options: missing index or DOM tree' };
          }
          const domIndex = this.resolveElementIndex(perceptionIndex, context);
          if (domIndex === null) {
            return { success: false, message: `Element e${perceptionIndex} not found` };
          }
          return page.getDropdownOptions(domIndex, domTree);
        }

        case 'hover_element': {
          const perceptionIndex = safeParams['index'] as number;
          if (typeof perceptionIndex !== 'number' || !domTree) {
            return { success: false, message: 'Invalid hover: missing index or DOM tree' };
          }
          const domIndex = this.resolveElementIndex(perceptionIndex, context);
          if (domIndex === null) {
            return { success: false, message: `Element e${perceptionIndex} not found` };
          }
          return page.hoverElement(domIndex, domTree);
        }

        case 'focus_element': {
          const perceptionIndex = safeParams['index'] as number;
          if (typeof perceptionIndex !== 'number' || !domTree) {
            return { success: false, message: 'Invalid focus: missing index or DOM tree' };
          }
          const domIndex = this.resolveElementIndex(perceptionIndex, context);
          if (domIndex === null) {
            return { success: false, message: `Element e${perceptionIndex} not found` };
          }
          return page.focusElement(domIndex, domTree);
        }

        case 'wait': {
          const waitDuration = Math.min((safeParams['duration'] as number) || 2000, 30000);
          await this.delay(waitDuration);
          return { success: true, message: `Waited ${waitDuration}ms` };
        }

        case 'wait_for_element':
          return page.waitForElement(
            (safeParams['selector'] as string) || '',
            (safeParams['timeout'] as number) || 10000
          );

        case 'wait_for_navigation':
          return page.waitForNavigation((safeParams['timeout'] as number) || 10000);

        case 'wait_for_network_idle':
          return page.waitForNetworkIdle(
            (safeParams['timeout'] as number) || 10000,
            (safeParams['idleTime'] as number) || 500
          );

        case 'extract_content': {
          const extractResult = await page.extractContent();
          if (extractResult.success && extractResult.message) {
            context.extractedContent = extractResult.message;
          }
          return extractResult;
        }

        case 'cache_content':
          if (!context.cachedContent) {
            context.cachedContent = {};
          }
          context.cachedContent[(safeParams['key'] as string) || 'default'] = (safeParams['content'] as string) || '';
          return { 
            success: true, 
            message: `Cached content under key: ${safeParams['key'] || 'default'}` 
          };

        case 'open_tab': {
          const url = safeParams['url'] as string;
          if (!url) {
            return { success: false, message: 'Invalid open_tab: missing URL' };
          }
          return page.openTab(url);
        }

        case 'switch_tab': {
          const tabIndex = safeParams['tabIndex'] as number;
          if (typeof tabIndex !== 'number') {
            return { success: false, message: 'Invalid switch_tab: missing tab index' };
          }
          return page.switchTab(tabIndex);
        }

        case 'close_tab':
          return page.closeTab();

        case 'done':
          // This should be handled before executeAction is called
          return { success: true, message: (safeParams['answer'] as string) || 'Task completed' };

        default:
          return { success: false, message: `Unknown action: ${name}` };
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Action ${name} threw error:`, errorMessage);
      return { success: false, message: `Action error: ${errorMessage}` };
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

/**
 * Planner - Creates execution plans for complex tasks
 * Used in 'plan' mode to generate a full action tree before execution
 */

import { ChatGroq } from '@langchain/groq';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { 
  ExecutionPlan, 
  PlanStep, 
  PlanLoop, 
  PageSummary,
  CompressedElement,
  PlanCondition,
} from './types';
import { ExecutionPlanSchema } from './types';
import { logger } from '../utils';

// ============================================================================
// PLANNER PROMPTS
// ============================================================================

const PLANNER_SYSTEM_PROMPT = `You are a browser automation planner. Given a task and page state, create a detailed execution plan.

## Your Role
Create a JSON execution plan that can be run deterministically. The plan should:
1. Break down the task into atomic steps
2. Handle potential failures gracefully
3. Use loops for repetitive actions (e.g., "click all buttons matching X")
4. Include conditions where needed

## Available Actions
- click_element: Click element by ID (params: { elementId: string })
- input_text: Type into input (params: { elementId: string, text: string })
- navigate: Go to URL (params: { url: string })
- search_google: Google search (params: { query: string })
- scroll: Scroll page (params: { direction: "up"|"down", amount: number })
- scroll_to_text: Find text (params: { text: string })
- go_back: Browser back
- press_key: Press key (params: { key: string })
- select_option: Select dropdown (params: { elementId: string, value: string })
- wait: Wait ms (params: { duration: number })
- wait_for_element: Wait for selector (params: { selector: string, timeout: number })
- extract_content: Get page text
- done: Complete task (params: { answer: string })

## Plan Structure
{
  "id": "plan_<timestamp>",
  "goal": "Original task description",
  "estimatedSteps": <number>,
  "steps": [
    {
      "id": "step_1",
      "order": 1,
      "action": "action_name",
      "params": { ... },
      "intent": "Why this step",
      "onFailure": "skip|retry|abort|continue",
      "maxRetries": 2,
      "waitAfter": 500
    }
  ],
  "loops": [
    {
      "id": "loop_1",
      "description": "What this loop does",
      "selector": "CSS selector for elements to iterate",
      "maxIterations": 10,
      "actions": [ ...steps for each element... ]
    }
  ],
  "metadata": {
    "pageType": "detected page type",
    "complexity": "simple|medium|complex"
  }
}

## Rules
1. Use element IDs from the provided elements (e.g., "e0", "e5")
2. Each step must have a clear intent
3. Set appropriate onFailure strategies:
   - "abort" for critical steps (login, payment)
   - "skip" for optional steps
   - "retry" for flaky operations (with maxRetries)
   - "continue" to proceed regardless
4. Use loops for repetitive patterns
5. Include wait_for_element after navigation/clicks that trigger page changes
6. Keep plans concise - don't over-engineer simple tasks

## Output
Respond with ONLY valid JSON matching the plan structure. No markdown, no explanation.`;

const createPlannerUserPrompt = (
  task: string,
  pageSummary: PageSummary,
  elements: CompressedElement[]
) => {
  const elementList = elements.map(el => {
    const attrs = [];
    if (el.type) attrs.push(`type=${el.type}`);
    if (el.placeholder) attrs.push(`placeholder="${el.placeholder}"`);
    if (el.href) attrs.push(`href=${el.href}`);
    return `[${el.id}] ${el.tag}: "${el.text || ''}" ${attrs.length ? `(${attrs.join(', ')})` : ''}`.trim();
  }).join('\n');

  return `## Task
${task}

## Page Info
- Type: ${pageSummary.type}
- Title: ${pageSummary.title}
- URL: ${pageSummary.url}
${pageSummary.description}

## Available Elements
${elementList}

Create an execution plan for this task.`;
};

// ============================================================================
// PLANNER CLASS
// ============================================================================

export class Planner {
  private llm: ChatGroq;

  constructor(apiKey: string, modelName: string) {
    this.llm = new ChatGroq({
      apiKey,
      model: modelName,
      temperature: 0.1,
      maxTokens: 4096,
    });
  }

  /**
   * Create an execution plan for a task
   */
  async createPlan(
    task: string,
    pageSummary: PageSummary,
    elements: CompressedElement[]
  ): Promise<ExecutionPlan> {
    logger.agent('📋 Creating execution plan for:', task.substring(0, 50));
    
    const userPrompt = createPlannerUserPrompt(task, pageSummary, elements);
    
    const messages = [
      new SystemMessage(PLANNER_SYSTEM_PROMPT),
      new HumanMessage(userPrompt),
    ];

    try {
      const response = await this.llm.invoke(messages);
      const content = response.content as string;

      // Extract JSON from response
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No valid JSON found in planner response');
      }

      const parsed = JSON.parse(jsonMatch[0]);
      
      // Validate with Zod schema
      const validated = ExecutionPlanSchema.parse(parsed);
      
      logger.agent('✅ Plan created:', validated.steps.length, 'steps');
      return validated as ExecutionPlan;
    } catch (error) {
      logger.error('Failed to create plan:', error);
      
      // Return a simple fallback plan
      return this.createFallbackPlan(task);
    }
  }

  /**
   * Create a simple fallback plan when LLM fails
   */
  private createFallbackPlan(task: string): ExecutionPlan {
    return {
      id: `plan_${Date.now()}`,
      goal: task,
      createdAt: Date.now(),
      estimatedSteps: 1,
      steps: [
        {
          id: 'step_fallback',
          order: 1,
          action: 'done',
          params: { answer: 'Unable to create execution plan. Please try again or use fast mode.' },
          intent: 'Fallback completion',
          onFailure: 'abort',
        },
      ],
      metadata: {
        pageType: 'unknown',
        complexity: 'simple',
      },
    };
  }

  /**
   * Validate a plan before execution
   */
  validatePlan(plan: ExecutionPlan, availableElementIds: string[]): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Check if referenced elements exist
    for (const step of plan.steps) {
      if (step.params.elementId) {
        const elementId = step.params.elementId as string;
        if (!availableElementIds.includes(elementId)) {
          errors.push(`Step ${step.id}: Element ${elementId} not found on page`);
        }
      }
    }

    // Check for loops
    if (plan.loops) {
      for (const loop of plan.loops) {
        if (loop.maxIterations > 50) {
          warnings.push(`Loop ${loop.id}: maxIterations (${loop.maxIterations}) is very high`);
        }
      }
    }

    // Check estimated steps
    const actualSteps = plan.steps.length + (plan.loops?.reduce((sum, l) => sum + l.actions.length * l.maxIterations, 0) || 0);
    if (actualSteps > 100) {
      warnings.push(`Plan may execute up to ${actualSteps} actions - consider breaking into smaller tasks`);
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Check if a condition is met
   */
  async checkCondition(
    condition: PlanCondition,
    pageUrl: string,
    pageContent: string,
    elementIds: string[]
  ): Promise<boolean> {
    let result = false;

    switch (condition.type) {
      case 'element_exists':
        result = elementIds.some(id => id === condition.value);
        break;
      case 'element_not_exists':
        result = !elementIds.some(id => id === condition.value);
        break;
      case 'url_contains':
        result = pageUrl.includes(condition.value);
        break;
      case 'url_matches':
        result = new RegExp(condition.value).test(pageUrl);
        break;
      case 'text_contains':
        result = pageContent.includes(condition.value);
        break;
      case 'custom':
        // Custom conditions need to be handled by the executor
        result = true;
        break;
    }

    return condition.negate ? !result : result;
  }
}

// ============================================================================
// TYPES
// ============================================================================

interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ============================================================================
// PLAN UTILITIES
// ============================================================================

/**
 * Format plan for display in UI
 */
export function formatPlanForDisplay(plan: ExecutionPlan): string {
  const lines: string[] = [];
  
  lines.push(`📋 Execution Plan: ${plan.goal}`);
  lines.push(`   Estimated steps: ${plan.estimatedSteps}`);
  lines.push('');
  lines.push('Steps:');
  
  for (const step of plan.steps) {
    const icon = step.onFailure === 'abort' ? '🔴' : step.onFailure === 'retry' ? '🟡' : '🟢';
    lines.push(`${icon} ${step.order}. ${step.action}: ${step.intent}`);
  }
  
  if (plan.loops && plan.loops.length > 0) {
    lines.push('');
    lines.push('Loops:');
    for (const loop of plan.loops) {
      lines.push(`🔄 ${loop.description} (max ${loop.maxIterations} iterations)`);
    }
  }
  
  return lines.join('\n');
}

/**
 * Estimate plan execution time
 */
export function estimatePlanDuration(plan: ExecutionPlan): number {
  let totalMs = 0;
  
  for (const step of plan.steps) {
    // Base time per step
    totalMs += 1000;
    
    // Add waitAfter
    if (step.waitAfter) {
      totalMs += step.waitAfter;
    }
    
    // Navigation/search takes longer
    if (['navigate', 'search_google', 'go_back'].includes(step.action)) {
      totalMs += 2000;
    }
  }
  
  // Loops
  if (plan.loops) {
    for (const loop of plan.loops) {
      totalMs += loop.actions.length * loop.maxIterations * 1000;
    }
  }
  
  return totalMs;
}

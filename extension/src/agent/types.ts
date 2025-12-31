/**
 * Core Agent Types
 * Defines interfaces for perception, planning, and execution
 */

import { z } from 'zod';

// ============================================================================
// PERCEPTION TYPES
// ============================================================================

/**
 * Compressed element representation for token efficiency
 * ~30 tokens per element vs ~80 for full representation
 */
export interface CompressedElement {
  id: string;           // Stable ID for this DOM snapshot (e.g., "e0", "e1")
  tag: string;          // Simplified tag (button, link, input, etc.)
  text: string;         // Truncated visible text (max 50 chars)
  role?: string;        // ARIA role if present
  type?: string;        // Input type if applicable
  placeholder?: string; // Input placeholder
  href?: string;        // Link href (domain only for external)
  disabled?: boolean;   // Is element disabled
  checked?: boolean;    // Checkbox/radio state
  selected?: boolean;   // Select option state
  rect: {               // Bounding box for viewport checks
    x: number;
    y: number;
    width: number;
    height: number;
  };
  landmark?: string;    // Semantic section (header, nav, main, footer, aside)
}

/**
 * Element map for bidirectional lookup
 * Agent uses ID → system resolves to actual DOM element
 */
export interface ElementMap {
  byId: Map<string, ElementSelector>;
  bySelector: Map<string, string>;
}

export interface ElementSelector {
  xpath: string;
  cssSelector?: string;
  index: number;        // Original DOM tree index
}

/**
 * Page summary - generated once per URL, cached
 */
export interface PageSummary {
  url: string;
  title: string;
  type: PageType;
  description: string;  // 1-2 sentence summary
  landmarks: string[];  // Detected sections
  forms: FormSummary[];
  cachedAt: number;
}

export type PageType = 
  | 'login'
  | 'signup'
  | 'search'
  | 'search-results'
  | 'article'
  | 'list'
  | 'form'
  | 'checkout'
  | 'profile'
  | 'settings'
  | 'dashboard'
  | 'error'
  | 'unknown';

export interface FormSummary {
  id?: string;
  action?: string;
  fields: string[];     // Field names/labels
  submitButton?: string;
}

/**
 * Complete perception output
 */
export interface PerceptionResult {
  summary: PageSummary;
  elements: CompressedElement[];
  elementMap: ElementMap;
  viewport: {
    width: number;
    height: number;
    scrollY: number;
    scrollHeight: number;
  };
  tokenEstimate: number;  // Estimated tokens for this perception
}

// ============================================================================
// PLAN TYPES
// ============================================================================

/**
 * Execution plan artifact - JSON structure created by Planner
 */
export interface ExecutionPlan {
  id: string;
  goal: string;
  createdAt: number;
  estimatedSteps: number;
  steps: PlanStep[];
  loops?: PlanLoop[];
  metadata?: {
    pageType: PageType;
    complexity: 'simple' | 'medium' | 'complex';
  };
}

/**
 * Single step in a plan
 */
export interface PlanStep {
  id: string;
  order: number;
  action: string;         // Action name from actions.ts
  params: Record<string, unknown>;
  intent: string;         // Human-readable explanation
  waitAfter?: number;     // ms to wait after this step
  condition?: PlanCondition;
  onFailure: 'skip' | 'retry' | 'abort' | 'continue';
  maxRetries?: number;
  dependsOn?: string[];   // Step IDs this depends on
}

/**
 * Loop construct for repetitive actions
 */
export interface PlanLoop {
  id: string;
  description: string;
  selector: string;       // Element selector pattern to iterate
  maxIterations: number;
  actions: PlanStep[];    // Actions to perform on each element
  breakCondition?: PlanCondition;
}

/**
 * Condition for conditional execution
 */
export interface PlanCondition {
  type: 'element_exists' | 'element_not_exists' | 'url_contains' | 'url_matches' | 'text_contains' | 'custom';
  value: string;          // Selector, URL pattern, or text to check
  negate?: boolean;
}

/**
 * Plan execution state
 */
export interface PlanExecutionState {
  planId: string;
  currentStepIndex: number;
  currentLoopIndex?: number;
  loopIteration?: number;
  completedSteps: string[];
  failedSteps: string[];
  skippedSteps: string[];
  status: 'running' | 'completed' | 'failed' | 'paused';
  startedAt: number;
  error?: string;
}

// ============================================================================
// AGENT STATE TYPES
// ============================================================================

/**
 * Agent execution mode
 */
export type AgentMode = 'fast' | 'plan';

/**
 * Enhanced agent context with perception
 */
export interface AgentState {
  mode: AgentMode;
  task: string;
  tabId: number;
  
  // Perception
  perception: PerceptionResult | null;
  lastUrl: string | null;
  
  // History
  previousActions: ActionRecord[];
  stepCount: number;
  
  // Plan mode specific
  plan?: ExecutionPlan;
  planState?: PlanExecutionState;
  
  // Timing
  startTime: number;
  lastActionTime: number;
  
  // Memory
  extractedContent?: string;
  facts: Map<string, string>;
}

/**
 * Structured action record (better than string history)
 */
export interface ActionRecord {
  stepNumber: number;
  timestamp: number;
  action: string;
  params: Record<string, unknown>;
  intent: string;
  result: 'success' | 'failed' | 'skipped';
  message: string;
  durationMs: number;
}

// ============================================================================
// ZOD SCHEMAS FOR VALIDATION
// ============================================================================

export const PlanStepSchema = z.object({
  id: z.string(),
  order: z.number(),
  action: z.string(),
  params: z.record(z.unknown()),
  intent: z.string(),
  waitAfter: z.number().optional(),
  condition: z.object({
    type: z.enum(['element_exists', 'element_not_exists', 'url_contains', 'url_matches', 'text_contains', 'custom']),
    value: z.string(),
    negate: z.boolean().optional(),
  }).optional(),
  onFailure: z.enum(['skip', 'retry', 'abort', 'continue']),
  maxRetries: z.number().optional(),
  dependsOn: z.array(z.string()).optional(),
});

export const PlanLoopSchema = z.object({
  id: z.string(),
  description: z.string(),
  selector: z.string(),
  maxIterations: z.number(),
  actions: z.array(PlanStepSchema),
  breakCondition: z.object({
    type: z.enum(['element_exists', 'element_not_exists', 'url_contains', 'url_matches', 'text_contains', 'custom']),
    value: z.string(),
    negate: z.boolean().optional(),
  }).optional(),
});

export const ExecutionPlanSchema = z.object({
  id: z.string(),
  goal: z.string(),
  createdAt: z.number(),
  estimatedSteps: z.number(),
  steps: z.array(PlanStepSchema),
  loops: z.array(PlanLoopSchema).optional(),
  metadata: z.object({
    pageType: z.string(),
    complexity: z.enum(['simple', 'medium', 'complex']),
  }).optional(),
});

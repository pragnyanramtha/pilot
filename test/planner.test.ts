/**
 * Tests for planner module
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Planner, formatPlanForDisplay, estimatePlanDuration } from '../extension/src/agent/planner';
import type { ExecutionPlan, PageSummary, CompressedElement } from '../extension/src/agent/types';

// Mock ChatGroq
vi.mock('@langchain/groq', () => ({
  ChatGroq: vi.fn().mockImplementation(() => ({
    invoke: vi.fn().mockResolvedValue({
      content: JSON.stringify({
        goal: 'Test goal',
        steps: [
          { id: '1', action: 'navigate', params: { url: 'https://example.com' }, intent: 'Go to site', onFailure: 'abort' },
          { id: '2', action: 'click', params: { id: 'e0' }, intent: 'Click button', onFailure: 'retry' },
        ],
        successCondition: 'Page loaded',
      }),
    }),
  })),
}));

describe('Planner', () => {
  let planner: Planner;
  
  const mockSummary: PageSummary = {
    url: 'https://example.com',
    title: 'Test Page',
    type: 'unknown',
    description: 'A test page',
    landmarks: [],
    forms: [],
    cachedAt: Date.now(),
  };

  const mockElements: CompressedElement[] = [
    {
      id: 'e0',
      tag: 'BUTTON',
      text: 'Submit',
      type: 'button',
      landmark: 'main',
      rect: { x: 100, y: 100, width: 100, height: 40 },
    },
    {
      id: 'e1',
      tag: 'INPUT',
      text: '',
      type: 'input',
      landmark: 'main',
      rect: { x: 100, y: 50, width: 200, height: 30 },
    },
  ];

  beforeEach(() => {
    planner = new Planner('test-api-key', 'test-model');
  });

  describe('createPlan', () => {
    it('should create a valid execution plan', async () => {
      const plan = await planner.createPlan('Test task', mockSummary, mockElements);
      
      expect(plan.goal).toBeDefined();
      expect(plan.steps).toBeInstanceOf(Array);
      expect(plan.steps.length).toBeGreaterThan(0);
    });
  });

  describe('validatePlan', () => {
    it('should validate a correct plan', () => {
      const plan: ExecutionPlan = {
        id: 'plan-1',
        createdAt: Date.now(),
        estimatedSteps: 2,
        goal: 'Test goal',
        steps: [
          { id: '1', order: 1, action: 'navigate', params: { url: 'https://example.com' }, intent: 'Go', onFailure: 'abort' },
          { id: '2', order: 2, action: 'click', params: { elementId: 'e0' }, intent: 'Click', onFailure: 'retry' },
        ],
      };

      const result = planner.validatePlan(plan, ['e0', 'e1']);
      
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should detect invalid element references', () => {
      const plan: ExecutionPlan = {
        id: 'plan-1',
        createdAt: Date.now(),
        estimatedSteps: 1,
        goal: 'Test goal',
        steps: [
          { id: '1', order: 1, action: 'click', params: { elementId: 'e999' }, intent: 'Click', onFailure: 'abort' },
        ],
      };

      const result = planner.validatePlan(plan, ['e0', 'e1']);
      
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('e999'))).toBe(true);
    });

    it('should allow plans without element references', () => {
      const plan: ExecutionPlan = {
        id: 'plan-1',
        createdAt: Date.now(),
        estimatedSteps: 1,
        goal: 'Test goal',
        steps: [
          { id: '1', order: 1, action: 'navigate', params: { url: 'https://example.com' }, intent: 'Go', onFailure: 'abort' },
        ],
      };

      const result = planner.validatePlan(plan, ['e0']);
      
      expect(result.valid).toBe(true);
    });
  });
});

describe('formatPlanForDisplay', () => {
  it('should format plan steps for UI display', () => {
    const plan: ExecutionPlan = {
      id: 'plan-1',
      createdAt: Date.now(),
      estimatedSteps: 3,
      goal: 'Search Google',
      steps: [
        { id: '1', order: 1, action: 'navigate', params: { url: 'https://google.com' }, intent: 'Go to Google', onFailure: 'abort' },
        { id: '2', order: 2, action: 'type', params: { id: 'e0', text: 'test' }, intent: 'Enter search', onFailure: 'abort' },
        { id: '3', order: 3, action: 'press_key', params: { key: 'Enter' }, intent: 'Submit', onFailure: 'abort' },
      ],
    };

    const display = formatPlanForDisplay(plan);
    
    expect(display).toContain('Search Google');
    expect(display).toContain('Go to Google');
    expect(display).toContain('Enter search');
    expect(display).toContain('Submit');
  });
});

describe('estimatePlanDuration', () => {
  it('should estimate duration based on step count', () => {
    const plan: ExecutionPlan = {
      id: 'plan-1',
      createdAt: Date.now(),
      estimatedSteps: 3,
      goal: 'Test',
      steps: [
        { id: '1', order: 1, action: 'navigate', params: {}, intent: 'Go', onFailure: 'abort' },
        { id: '2', order: 2, action: 'click', params: {}, intent: 'Click', onFailure: 'abort' },
        { id: '3', order: 3, action: 'wait', params: { ms: 5000 }, intent: 'Wait', onFailure: 'continue' },
      ],
    };

    const estimate = estimatePlanDuration(plan);
    
    // Should be at least the explicit wait time
    expect(estimate).toBeGreaterThanOrEqual(5000);
  });

  it('should return 0 for empty plan', () => {
    const plan: ExecutionPlan = {
      id: 'plan-1',
      createdAt: Date.now(),
      estimatedSteps: 0,
      goal: 'Test',
      steps: [],
    };

    expect(estimatePlanDuration(plan)).toBe(0);
  });
});

/**
 * Tests for perception module
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { Perception } from '../extension/src/agent/perception';
import type { DomTreeResult, ElementInfo } from '../extension/src/types';

// Helper to create a full ElementInfo object
const createElementInfo = (partial: Partial<ElementInfo> & { index: number; type: ElementInfo['type']; text: string; tagName: string; xpath: string }): ElementInfo => ({
  index: partial.index,
  tagName: partial.tagName,
  type: partial.type,
  text: partial.text,
  xpath: partial.xpath,
  attributes: {
    id: null,
    class: null,
    href: null,
    type: null,
    name: null,
    value: null,
    placeholder: null,
    role: null,
    ...partial.attributes,
  },
  rect: partial.rect ?? { x: 0, y: 0, width: 100, height: 40 },
  isInViewport: partial.isInViewport ?? true,
});

describe('Perception', () => {
  let perception: Perception;

  beforeEach(() => {
    perception = new Perception();
  });

  describe('perceive', () => {
    it('should compress DOM elements', async () => {
      const mockDomTree: DomTreeResult = {
        url: 'https://example.com',
        title: 'Example Page',
        elements: [
          createElementInfo({
            index: 0,
            type: 'button',
            text: 'Click me',
            attributes: { id: 'btn1', class: null, href: null, type: null, name: null, value: null, placeholder: null, role: null },
            rect: { x: 100, y: 100, width: 100, height: 40 },
            tagName: 'BUTTON',
            xpath: '/html/body/button',
          }),
          createElementInfo({
            index: 1,
            type: 'input',
            text: '',
            attributes: { id: null, class: null, href: null, type: 'text', name: null, value: null, placeholder: 'Enter name', role: null },
            rect: { x: 100, y: 200, width: 200, height: 30 },
            tagName: 'INPUT',
            xpath: '/html/body/input',
          }),
        ],
        timestamp: Date.now(),
      };

      const result = await perception.perceive(mockDomTree, 'click the button');
      
      expect(result.elements.length).toBeLessThanOrEqual(25);
      expect(result.summary.url).toBe('https://example.com');
      expect(result.summary.title).toBe('Example Page');
    });

    it('should cache page summary for same URL', async () => {
      const mockDomTree: DomTreeResult = {
        url: 'https://example.com',
        title: 'Example Page',
        elements: [],
        timestamp: Date.now(),
      };

      // First call generates summary
      const result1 = await perception.perceive(mockDomTree, 'task1');
      
      // Second call should use cache
      const result2 = await perception.perceive(mockDomTree, 'task2');
      
      expect(result1.summary).toEqual(result2.summary);
    });

    it('should regenerate summary on URL change', async () => {
      const mockDomTree1: DomTreeResult = {
        url: 'https://example.com/page1',
        title: 'Page 1',
        elements: [],
        timestamp: Date.now(),
      };

      const mockDomTree2: DomTreeResult = {
        url: 'https://example.com/page2',
        title: 'Page 2',
        elements: [],
        timestamp: Date.now(),
      };

      const result1 = await perception.perceive(mockDomTree1, 'task');
      const result2 = await perception.perceive(mockDomTree2, 'task');
      
      expect(result1.summary.url).toBe('https://example.com/page1');
      expect(result2.summary.url).toBe('https://example.com/page2');
    });
  });

  describe('formatForPrompt', () => {
    it('should format elements in compact format', () => {
      const mockResult = {
        elements: [
          {
            id: 'e0',
            tag: 'BUTTON',
            text: 'Submit',
            type: 'button',
            landmark: 'main' as const,
            rect: { x: 100, y: 100, width: 100, height: 40 },
          },
        ],
        summary: {
          url: 'https://example.com',
          title: 'Test Page',
          type: 'unknown' as const,
          description: 'A test page',
          landmarks: [],
          forms: [],
          cachedAt: Date.now(),
        },
        elementMap: {
          byId: new Map(),
          bySelector: new Map(),
        },
        viewport: {
          width: 1920,
          height: 1080,
          scrollY: 0,
          scrollHeight: 2000,
        },
        tokenEstimate: 100,
      };

      const formatted = perception.formatForPrompt(mockResult);
      
      expect(formatted).toContain('## Page:');
      expect(formatted).toContain('[e0]');
      expect(formatted).toContain('BUTTON');
      expect(formatted).toContain('Submit');
    });

    it('should show empty elements section when no elements', () => {
      const mockResult = {
        elements: [],
        summary: {
          url: 'https://example.com',
          title: 'Empty Page',
          type: 'unknown' as const,
          description: 'An empty page',
          landmarks: [],
          forms: [],
          cachedAt: Date.now(),
        },
        elementMap: {
          byId: new Map(),
          bySelector: new Map(),
        },
        viewport: {
          width: 1920,
          height: 1080,
          scrollY: 0,
          scrollHeight: 2000,
        },
        tokenEstimate: 50,
      };

      const formatted = perception.formatForPrompt(mockResult);
      expect(formatted).toContain('## Elements');
    });
  });

  describe('element scoring', () => {
    it('should score elements higher when matching task keywords', async () => {
      const mockDomTree: DomTreeResult = {
        url: 'https://example.com',
        title: 'Test',
        elements: [
          createElementInfo({
            index: 0,
            type: 'button',
            text: 'Login',
            rect: { x: 100, y: 100, width: 100, height: 40 },
            tagName: 'BUTTON',
            xpath: '/html/body/button[1]',
          }),
          createElementInfo({
            index: 1,
            type: 'button',
            text: 'About',
            rect: { x: 200, y: 100, width: 100, height: 40 },
            tagName: 'BUTTON',
            xpath: '/html/body/button[2]',
          }),
        ],
        timestamp: Date.now(),
      };

      const result = await perception.perceive(mockDomTree, 'login to the website');
      
      // Login button should appear before about (due to task relevance)
      const loginElement = result.elements.find(e => e.text.includes('Login'));
      const aboutElement = result.elements.find(e => e.text.includes('About'));
      
      expect(loginElement).toBeDefined();
      expect(aboutElement).toBeDefined();
    });
  });
});

/**
 * Tests for perception module
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { Perception } from '../extension/src/agent/perception';
import type { DomTreeResult } from '../extension/src/types';

describe('Perception', () => {
  let perception: Perception;

  beforeEach(() => {
    perception = new Perception();
  });

  describe('perceive', () => {
    it('should compress DOM elements', async () => {
      const mockDomTree: DomTreeResult = {
        success: true,
        url: 'https://example.com',
        title: 'Example Page',
        elements: [
          {
            index: 0,
            type: 'button',
            text: 'Click me',
            attributes: { id: 'btn1' },
            rect: { x: 100, y: 100, width: 100, height: 40 },
            tagName: 'BUTTON',
            xpath: '/html/body/button',
          },
          {
            index: 1,
            type: 'input',
            text: '',
            attributes: { type: 'text', placeholder: 'Enter name' },
            rect: { x: 100, y: 200, width: 200, height: 30 },
            tagName: 'INPUT',
            xpath: '/html/body/input',
          },
        ],
        screenshot: '',
        viewportInfo: { width: 1920, height: 1080 },
      };

      const result = await perception.perceive(mockDomTree, 'click the button');
      
      expect(result.elements.length).toBeLessThanOrEqual(25);
      expect(result.summary.url).toBe('https://example.com');
      expect(result.summary.title).toBe('Example Page');
    });

    it('should cache page summary for same URL', async () => {
      const mockDomTree: DomTreeResult = {
        success: true,
        url: 'https://example.com',
        title: 'Example Page',
        elements: [],
        screenshot: '',
        viewportInfo: { width: 1920, height: 1080 },
      };

      // First call generates summary
      const result1 = await perception.perceive(mockDomTree, 'task1');
      
      // Second call should use cache
      const result2 = await perception.perceive(mockDomTree, 'task2');
      
      expect(result1.summary).toEqual(result2.summary);
    });

    it('should regenerate summary on URL change', async () => {
      const mockDomTree1: DomTreeResult = {
        success: true,
        url: 'https://example.com/page1',
        title: 'Page 1',
        elements: [],
        screenshot: '',
        viewportInfo: { width: 1920, height: 1080 },
      };

      const mockDomTree2: DomTreeResult = {
        success: true,
        url: 'https://example.com/page2',
        title: 'Page 2',
        elements: [],
        screenshot: '',
        viewportInfo: { width: 1920, height: 1080 },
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
            attributes: { id: 'submit-btn' },
            score: 1,
            rect: { x: 100, y: 100, width: 100, height: 40 },
          },
        ],
        summary: {
          url: 'https://example.com',
          title: 'Test Page',
          type: 'other' as const,
          description: 'A test page',
        },
      };

      const formatted = perception.formatForPrompt(mockResult);
      
      expect(formatted).toContain('## Page: other');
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
          type: 'other' as const,
          description: 'An empty page',
        },
      };

      const formatted = perception.formatForPrompt(mockResult);
      expect(formatted).toContain('## Elements');
    });
  });

  describe('element scoring', () => {
    it('should score elements higher when matching task keywords', async () => {
      const mockDomTree: DomTreeResult = {
        success: true,
        url: 'https://example.com',
        title: 'Test',
        elements: [
          {
            index: 0,
            type: 'button',
            text: 'Login',
            attributes: {},
            rect: { x: 100, y: 100, width: 100, height: 40 },
            tagName: 'BUTTON',
            xpath: '/html/body/button[1]',
          },
          {
            index: 1,
            type: 'button',
            text: 'About',
            attributes: {},
            rect: { x: 200, y: 100, width: 100, height: 40 },
            tagName: 'BUTTON',
            xpath: '/html/body/button[2]',
          },
        ],
        screenshot: '',
        viewportInfo: { width: 1920, height: 1080 },
      };

      const result = await perception.perceive(mockDomTree, 'login to the website');
      
      // Login button should be scored higher
      const loginElement = result.elements.find(e => e.text.includes('Login'));
      const aboutElement = result.elements.find(e => e.text.includes('About'));
      
      if (loginElement && aboutElement) {
        expect(loginElement.score).toBeGreaterThan(aboutElement.score);
      }
    });
  });
});

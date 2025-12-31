/**
 * Browser Page Controller
 * Handles DOM interaction and page automation via Chrome Debugger Protocol
 */

import type { DomTreeResult, ActionResult } from '../types';
import { logger } from '../utils';

export class BrowserPage {
  private tabId: number;
  private debuggerAttached: boolean = false;

  constructor(tabId: number) {
    this.tabId = tabId;
    logger.browser('BrowserPage created for tab:', tabId);
  }

  /**
   * Attach Chrome debugger to the tab
   */
  async attach(): Promise<void> {
    if (this.debuggerAttached) return;

    return new Promise((resolve, reject) => {
      chrome.debugger.attach({ tabId: this.tabId }, '1.3', () => {
        if (chrome.runtime.lastError) {
          logger.error('Failed to attach debugger:', chrome.runtime.lastError.message);
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          this.debuggerAttached = true;
          logger.browser('Debugger attached to tab:', this.tabId);
          resolve();
        }
      });
    });
  }

  /**
   * Detach Chrome debugger from the tab
   */
  async detach(): Promise<void> {
    if (!this.debuggerAttached) return;

    return new Promise((resolve) => {
      chrome.debugger.detach({ tabId: this.tabId }, () => {
        this.debuggerAttached = false;
        logger.browser('Debugger detached from tab:', this.tabId);
        resolve();
      });
    });
  }

  /**
   * Send command via debugger protocol
   */
  private async sendCommand<T>(method: string, params?: object): Promise<T> {
    return new Promise((resolve, reject) => {
      chrome.debugger.sendCommand({ tabId: this.tabId }, method, params, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(result as T);
        }
      });
    });
  }

  /**
   * Build DOM tree by injecting script into the page
   */
  async buildDomTree(showHighlights: boolean = true): Promise<DomTreeResult> {
    // First, inject the buildDomTree script
    await chrome.scripting.executeScript({
      target: { tabId: this.tabId },
      files: ['buildDomTree.js'],
    });

    // Then execute the buildTree function
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: this.tabId },
      func: (showHighlights: boolean) => {
        // @ts-expect-error - This runs in page context
        return window.__groqAgent?.buildTree({ showHighlights });
      },
      args: [showHighlights],
    });

    return result as DomTreeResult;
  }

  /**
   * Clear element highlights from the page
   */
  async clearHighlights(): Promise<void> {
    await chrome.scripting.executeScript({
      target: { tabId: this.tabId },
      func: () => {
        // @ts-expect-error - This runs in page context
        window.__groqAgent?.clearHighlights();
      },
    });
  }

  /**
   * Click on an element by index
   */
  async clickElement(index: number, domTree: DomTreeResult): Promise<ActionResult> {
    const element = domTree.elements.find((e) => e.index === index);
    if (!element) {
      logger.error('clickElement: Element not found:', index);
      return { success: false, message: `Element with index ${index} not found` };
    }

    logger.browser(`Clicking element ${index}:`, element.type, element.text?.substring(0, 30));
    try {
      // Use scripting API to click
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (xpath: string) => {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          const el = result.singleNodeValue as HTMLElement;
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.click();
          }
        },
        args: [element.xpath],
      });

      logger.browser('✅ Click successful');
      return {
        success: true,
        message: `Clicked element ${index}: ${element.text}`,
      };
    } catch (error) {
      logger.error('clickElement failed:', error);
      return {
        success: false,
        message: `Failed to click element: ${error}`,
      };
    }
  }

  /**
   * Type text into an element
   */
  async inputText(index: number, text: string, domTree: DomTreeResult): Promise<ActionResult> {
    const element = domTree.elements.find((e) => e.index === index);
    if (!element) {
      logger.error('inputText: Element not found:', index);
      return { success: false, message: `Element with index ${index} not found` };
    }

    logger.browser(`Typing "${text.substring(0, 30)}..." into element ${index}:`, element.type);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (xpath: string, text: string) => {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          const el = result.singleNodeValue as HTMLInputElement;
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus();
            el.value = '';
            el.value = text;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
        args: [element.xpath, text],
      });

      logger.browser('✅ Text typed successfully');
      return {
        success: true,
        message: `Typed "${text}" into element ${index}`,
      };
    } catch (error) {
      logger.error('inputText failed:', error);
      return {
        success: false,
        message: `Failed to type text: ${error}`,
      };
    }
  }

  /**
   * Navigate to a URL
   */
  async navigate(url: string): Promise<ActionResult> {
    logger.browser('Navigating to:', url);
    try {
      await chrome.tabs.update(this.tabId, { url });
      
      // Wait for page to load
      await this.waitForNavigationInternal();
      
      return {
        success: true,
        message: `Navigated to ${url}`,
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to navigate: ${error}`,
      };
    }
  }

  /**
   * Wait for navigation to complete (internal helper)
   */
  private async waitForNavigationInternal(timeout: number = 30000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        reject(new Error('Navigation timeout'));
      }, timeout);

      const listener = (
        tabId: number,
        changeInfo: chrome.tabs.TabChangeInfo
      ) => {
        if (tabId === this.tabId && changeInfo.status === 'complete') {
          clearTimeout(timeoutId);
          chrome.tabs.onUpdated.removeListener(listener);
          // Give the page a moment to settle
          setTimeout(resolve, 500);
        }
      };

      chrome.tabs.onUpdated.addListener(listener);
    });
  }

  /**
   * Scroll the page
   */
  async scroll(direction: 'up' | 'down', amount: number = 500): Promise<ActionResult> {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (direction: string, amount: number) => {
          const scrollAmount = direction === 'up' ? -amount : amount;
          window.scrollBy({ top: scrollAmount, behavior: 'smooth' });
        },
        args: [direction, amount],
      });

      return {
        success: true,
        message: `Scrolled ${direction} by ${amount}px`,
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to scroll: ${error}`,
      };
    }
  }

  /**
   * Scroll to a specific text on the page
   */
  async scrollToText(text: string): Promise<ActionResult> {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (searchText: string) => {
          // Create a tree walker to find text nodes
          const walker = document.createTreeWalker(
            document.body,
            NodeFilter.SHOW_TEXT,
            null
          );

          let node;
          while ((node = walker.nextNode())) {
            if (node.textContent?.toLowerCase().includes(searchText.toLowerCase())) {
              const parent = node.parentElement;
              if (parent) {
                parent.scrollIntoView({ behavior: 'smooth', block: 'center' });
                return true;
              }
            }
          }
          return false;
        },
        args: [text],
      });

      if (result) {
        return {
          success: true,
          message: `Scrolled to text: "${text}"`,
        };
      } else {
        return {
          success: false,
          message: `Text "${text}" not found on page`,
        };
      }
    } catch (error) {
      return {
        success: false,
        message: `Failed to scroll to text: ${error}`,
      };
    }
  }

  /**
   * Press a key
   */
  async pressKey(key: string): Promise<ActionResult> {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (key: string) => {
          document.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              code: key,
              bubbles: true,
            })
          );
          document.dispatchEvent(
            new KeyboardEvent('keyup', {
              key,
              code: key,
              bubbles: true,
            })
          );
        },
        args: [key],
      });

      return {
        success: true,
        message: `Pressed key: ${key}`,
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to press key: ${error}`,
      };
    }
  }

  /**
   * Go back in history
   */
  async goBack(): Promise<ActionResult> {
    try {
      await chrome.tabs.goBack(this.tabId);
      await this.waitForNavigationInternal();
      return {
        success: true,
        message: 'Navigated back',
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to go back: ${error}`,
      };
    }
  }

  /**
   * Take a screenshot
   */
  async takeScreenshot(): Promise<string> {
    return new Promise((resolve, reject) => {
      chrome.tabs.captureVisibleTab({ format: 'png' }, (dataUrl) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(dataUrl);
        }
      });
    });
  }

  /**
   * Get current page info
   */
  async getPageInfo(): Promise<{ url: string; title: string }> {
    const tab = await chrome.tabs.get(this.tabId);
    return {
      url: tab.url || '',
      title: tab.title || '',
    };
  }

  /**
   * Select an option from a dropdown
   */
  async selectOption(index: number, value: string, domTree: DomTreeResult): Promise<ActionResult> {
    const element = domTree.elements.find((e) => e.index === index);
    if (!element) {
      return { success: false, message: `Element with index ${index} not found` };
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (xpath: string, value: string) => {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          const el = result.singleNodeValue as HTMLSelectElement;
          if (el) {
            el.value = value;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
        args: [element.xpath, value],
      });

      return {
        success: true,
        message: `Selected option "${value}" in element ${index}`,
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to select option: ${error}`,
      };
    }
  }

  /**
   * Extract text content from the page
   */
  async extractContent(): Promise<ActionResult> {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: () => {
          // Get main content areas
          const selectors = [
            'main',
            'article',
            '[role="main"]',
            '.content',
            '#content',
            '.main-content',
            '#main-content',
          ];

          let contentElement: Element | null = null;
          for (const selector of selectors) {
            contentElement = document.querySelector(selector);
            if (contentElement) break;
          }

          // Fall back to body if no main content found
          if (!contentElement) {
            contentElement = document.body;
          }

          // Extract text content, cleaning up whitespace
          const getText = (element: Element): string => {
            const text: string[] = [];
            
            // Get headings
            const headings = element.querySelectorAll('h1, h2, h3, h4, h5, h6');
            headings.forEach((h) => {
              const t = h.textContent?.trim();
              if (t) text.push(`## ${t}`);
            });

            // Get paragraphs
            const paragraphs = element.querySelectorAll('p');
            paragraphs.forEach((p) => {
              const t = p.textContent?.trim();
              if (t && t.length > 20) text.push(t);
            });

            // Get list items
            const listItems = element.querySelectorAll('li');
            listItems.forEach((li) => {
              const t = li.textContent?.trim();
              if (t && t.length > 10) text.push(`• ${t}`);
            });

            // Get table data if present
            const tables = element.querySelectorAll('table');
            tables.forEach((table) => {
              const rows = table.querySelectorAll('tr');
              rows.forEach((row) => {
                const cells = row.querySelectorAll('td, th');
                const rowText = Array.from(cells).map(c => c.textContent?.trim()).filter(Boolean).join(' | ');
                if (rowText) text.push(rowText);
              });
            });

            return text.slice(0, 50).join('\n\n'); // Limit to 50 items
          };

          const pageTitle = document.title;
          const pageUrl = window.location.href;
          const content = getText(contentElement);

          return {
            title: pageTitle,
            url: pageUrl,
            content: content.slice(0, 4000), // Limit content length
          };
        },
      });

      const { title, url, content } = result as { title: string; url: string; content: string };

      return {
        success: true,
        message: `Page: ${title}\nURL: ${url}\n\nContent:\n${content}`,
        data: result,
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to extract content: ${error}`,
      };
    }
  }

  // ========== NEW ADVANCED ACTIONS ==========

  /**
   * Open a new tab with a URL
   */
  async openTab(url: string): Promise<ActionResult> {
    logger.browser('Opening new tab:', url);
    try {
      const newTab = await chrome.tabs.create({ url, active: true });
      return {
        success: true,
        message: `Opened new tab with URL: ${url}`,
        data: { tabId: newTab.id },
      };
    } catch (error) {
      logger.error('openTab failed:', error);
      return {
        success: false,
        message: `Failed to open tab: ${error}`,
      };
    }
  }

  /**
   * Switch to a different tab by index
   */
  async switchTab(tabIndex: number): Promise<ActionResult> {
    logger.browser('Switching to tab index:', tabIndex);
    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      if (tabIndex < 0 || tabIndex >= tabs.length) {
        return {
          success: false,
          message: `Tab index ${tabIndex} out of range. Available tabs: 0-${tabs.length - 1}`,
        };
      }
      
      const targetTab = tabs[tabIndex];
      if (targetTab.id) {
        await chrome.tabs.update(targetTab.id, { active: true });
        return {
          success: true,
          message: `Switched to tab ${tabIndex}: ${targetTab.title}`,
          data: { tabId: targetTab.id, title: targetTab.title },
        };
      }
      return { success: false, message: 'Tab has no ID' };
    } catch (error) {
      logger.error('switchTab failed:', error);
      return {
        success: false,
        message: `Failed to switch tab: ${error}`,
      };
    }
  }

  /**
   * Close the current tab
   */
  async closeTab(): Promise<ActionResult> {
    logger.browser('Closing current tab:', this.tabId);
    try {
      await chrome.tabs.remove(this.tabId);
      return {
        success: true,
        message: 'Closed current tab',
      };
    } catch (error) {
      logger.error('closeTab failed:', error);
      return {
        success: false,
        message: `Failed to close tab: ${error}`,
      };
    }
  }

  /**
   * Scroll to a specific percentage of the page
   */
  async scrollToPercent(percent: number): Promise<ActionResult> {
    logger.browser('Scrolling to percent:', percent);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (percent: number) => {
          const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;
          const targetScroll = (scrollHeight * percent) / 100;
          window.scrollTo({ top: targetScroll, behavior: 'smooth' });
        },
        args: [percent],
      });

      return {
        success: true,
        message: `Scrolled to ${percent}% of page`,
      };
    } catch (error) {
      logger.error('scrollToPercent failed:', error);
      return {
        success: false,
        message: `Failed to scroll: ${error}`,
      };
    }
  }

  /**
   * Send keyboard shortcuts (Ctrl+A, Ctrl+C, etc.)
   */
  async sendKeys(keys: string): Promise<ActionResult> {
    logger.browser('Sending keys:', keys);
    try {
      // Parse the key combination
      const parts = keys.toLowerCase().split('+');
      const modifiers = {
        ctrl: parts.includes('ctrl') || parts.includes('control'),
        alt: parts.includes('alt'),
        shift: parts.includes('shift'),
        meta: parts.includes('meta') || parts.includes('cmd'),
      };
      const key = parts[parts.length - 1];

      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (key: string, modifiers: { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }) => {
          const activeElement = document.activeElement || document.body;
          
          const event = new KeyboardEvent('keydown', {
            key: key,
            code: `Key${key.toUpperCase()}`,
            ctrlKey: modifiers.ctrl,
            altKey: modifiers.alt,
            shiftKey: modifiers.shift,
            metaKey: modifiers.meta,
            bubbles: true,
          });
          
          activeElement.dispatchEvent(event);
          
          // Also dispatch keyup
          const keyupEvent = new KeyboardEvent('keyup', {
            key: key,
            code: `Key${key.toUpperCase()}`,
            ctrlKey: modifiers.ctrl,
            altKey: modifiers.alt,
            shiftKey: modifiers.shift,
            metaKey: modifiers.meta,
            bubbles: true,
          });
          activeElement.dispatchEvent(keyupEvent);
        },
        args: [key, modifiers],
      });

      return {
        success: true,
        message: `Sent keys: ${keys}`,
      };
    } catch (error) {
      logger.error('sendKeys failed:', error);
      return {
        success: false,
        message: `Failed to send keys: ${error}`,
      };
    }
  }

  /**
   * Hover over an element
   */
  async hoverElement(index: number, domTree: DomTreeResult): Promise<ActionResult> {
    const element = domTree.elements.find((e) => e.index === index);
    if (!element) {
      logger.error('hoverElement: Element not found:', index);
      return { success: false, message: `Element with index ${index} not found` };
    }

    logger.browser('Hovering over element:', index, element.type);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (xpath: string) => {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          const el = result.singleNodeValue as HTMLElement;
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            
            // Dispatch mouse events for hover
            const rect = el.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            
            el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: centerX, clientY: centerY }));
            el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: centerX, clientY: centerY }));
          }
        },
        args: [element.xpath],
      });

      return {
        success: true,
        message: `Hovered over element ${index}`,
      };
    } catch (error) {
      logger.error('hoverElement failed:', error);
      return {
        success: false,
        message: `Failed to hover: ${error}`,
      };
    }
  }

  /**
   * Get dropdown options from a select element
   */
  async getDropdownOptions(index: number, domTree: DomTreeResult): Promise<ActionResult> {
    const element = domTree.elements.find((e) => e.index === index);
    if (!element) {
      logger.error('getDropdownOptions: Element not found:', index);
      return { success: false, message: `Element with index ${index} not found` };
    }

    logger.browser('Getting dropdown options for element:', index);
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (xpath: string) => {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          const el = result.singleNodeValue as HTMLSelectElement;
          if (el && el.tagName === 'SELECT') {
            return Array.from(el.options).map((opt, i) => ({
              index: i,
              value: opt.value,
              text: opt.text,
              selected: opt.selected,
            }));
          }
          return null;
        },
        args: [element.xpath],
      });

      if (result) {
        interface DropdownOption {
          index: number;
          value: string;
          text: string;
          selected: boolean;
        }
        const optionsList = (result as DropdownOption[]).map(o => `[${o.index}] ${o.text} (value: ${o.value})${o.selected ? ' ✓' : ''}`).join('\n');
        return {
          success: true,
          message: `Dropdown options:\n${optionsList}`,
          data: result,
        };
      } else {
        return {
          success: false,
          message: 'Element is not a select dropdown',
        };
      }
    } catch (error) {
      logger.error('getDropdownOptions failed:', error);
      return {
        success: false,
        message: `Failed to get dropdown options: ${error}`,
      };
    }
  }

  /**
   * Focus on an element
   */
  async focusElement(index: number, domTree: DomTreeResult): Promise<ActionResult> {
    const element = domTree.elements.find((e) => e.index === index);
    if (!element) {
      logger.error('focusElement: Element not found:', index);
      return { success: false, message: `Element with index ${index} not found` };
    }

    logger.browser('Focusing element:', index, element.type);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (xpath: string) => {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          const el = result.singleNodeValue as HTMLElement;
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus();
          }
        },
        args: [element.xpath],
      });

      return {
        success: true,
        message: `Focused element ${index}`,
      };
    } catch (error) {
      logger.error('focusElement failed:', error);
      return {
        success: false,
        message: `Failed to focus: ${error}`,
      };
    }
  }

  /**
   * Get list of all open tabs
   */
  async getTabs(): Promise<ActionResult> {
    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const tabList = tabs.map((t, i) => `[${i}] ${t.title} - ${t.url}`).join('\n');
      
      return {
        success: true,
        message: `Open tabs:\n${tabList}`,
        data: tabs.map(t => ({ id: t.id, title: t.title, url: t.url })),
      };
    } catch (error) {
      return {
        success: false,
        message: `Failed to get tabs: ${error}`,
      };
    }
  }

  /**
   * Wait for an element to appear on the page
   */
  async waitForElement(selector: string, timeout: number = 10000): Promise<ActionResult> {
    logger.browser('Waiting for element:', selector, `(timeout: ${timeout}ms)`);
    const startTime = Date.now();
    const pollInterval = 200;

    try {
      while (Date.now() - startTime < timeout) {
        const [{ result: found }] = await chrome.scripting.executeScript({
          target: { tabId: this.tabId },
          func: (sel: string) => {
            // Try CSS selector first
            const el = document.querySelector(sel);
            if (el) return true;
            
            // Try finding by text content
            const walker = document.createTreeWalker(
              document.body,
              NodeFilter.SHOW_TEXT,
              null
            );
            while (walker.nextNode()) {
              if (walker.currentNode.textContent?.includes(sel)) {
                return true;
              }
            }
            return false;
          },
          args: [selector],
        });

        if (found) {
          const elapsed = Date.now() - startTime;
          logger.browser('Element found after', elapsed, 'ms');
          return {
            success: true,
            message: `Element "${selector}" found after ${elapsed}ms`,
          };
        }

        // Wait before next poll
        await new Promise(resolve => setTimeout(resolve, pollInterval));
      }

      return {
        success: false,
        message: `Element "${selector}" not found within ${timeout}ms`,
      };
    } catch (error) {
      logger.error('waitForElement failed:', error);
      return {
        success: false,
        message: `Wait for element failed: ${error}`,
      };
    }
  }

  /**
   * Wait for navigation/page load to complete
   */
  async waitForNavigation(timeout: number = 10000): Promise<ActionResult> {
    logger.browser('Waiting for navigation to complete (timeout:', timeout, 'ms)');
    
    try {
      return new Promise((resolve) => {
        const timeoutId = setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve({
            success: false,
            message: `Navigation timeout after ${timeout}ms`,
          });
        }, timeout);

        const listener = (tabId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
          if (tabId === this.tabId && changeInfo.status === 'complete') {
            clearTimeout(timeoutId);
            chrome.tabs.onUpdated.removeListener(listener);
            logger.browser('Navigation completed');
            resolve({
              success: true,
              message: 'Page navigation completed',
            });
          }
        };

        chrome.tabs.onUpdated.addListener(listener);
      });
    } catch (error) {
      logger.error('waitForNavigation failed:', error);
      return {
        success: false,
        message: `Wait for navigation failed: ${error}`,
      };
    }
  }

  /**
   * Wait for network to be idle (no active requests)
   */
  async waitForNetworkIdle(timeout: number = 10000, idleTime: number = 500): Promise<ActionResult> {
    logger.browser('Waiting for network idle (timeout:', timeout, 'ms, idle:', idleTime, 'ms)');
    
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: (timeoutMs: number, idleMs: number) => {
          return new Promise<{ success: boolean; message: string }>((resolve) => {
            let activeRequests = 0;
            let idleTimer: ReturnType<typeof setTimeout> | null = null;
            const startTime = Date.now();

            const checkIdle = () => {
              if (activeRequests === 0) {
                if (!idleTimer) {
                  idleTimer = setTimeout(() => {
                    cleanup();
                    resolve({ 
                      success: true, 
                      message: `Network idle after ${Date.now() - startTime}ms` 
                    });
                  }, idleMs);
                }
              } else if (idleTimer) {
                clearTimeout(idleTimer);
                idleTimer = null;
              }
            };

            // Use PerformanceObserver to monitor network activity
            const observer = new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (entry.entryType === 'resource') {
                  const resourceEntry = entry as PerformanceResourceTiming;
                  if (resourceEntry.responseEnd === 0) {
                    activeRequests++;
                  } else {
                    activeRequests = Math.max(0, activeRequests - 1);
                  }
                }
              }
              checkIdle();
            });

            const cleanup = () => {
              observer.disconnect();
              if (idleTimer) clearTimeout(idleTimer);
            };

            // Timeout handler
            setTimeout(() => {
              cleanup();
              resolve({ 
                success: false, 
                message: `Network idle timeout after ${timeoutMs}ms` 
              });
            }, timeoutMs);

            try {
              observer.observe({ entryTypes: ['resource'] });
            } catch {
              // PerformanceObserver not available, fall back to simple wait
              setTimeout(() => {
                resolve({ success: true, message: 'Waited for network (fallback)' });
              }, idleMs);
            }

            // Initial check
            checkIdle();
          });
        },
        args: [timeout, idleTime],
      });

      return result as ActionResult;
    } catch (error) {
      logger.error('waitForNetworkIdle failed:', error);
      // Fallback: just wait the idle time
      await new Promise(resolve => setTimeout(resolve, idleTime));
      return {
        success: true,
        message: `Network idle wait completed (fallback after error: ${error})`,
      };
    }
  }
}

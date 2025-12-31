/**
 * Perception Module
 * Handles DOM compression, element mapping, and page summarization
 * Goal: Reduce token usage from ~7500 to ~500 per step
 */

import type { 
  PerceptionResult, 
  CompressedElement, 
  ElementMap, 
  PageSummary, 
  PageType,
  FormSummary,
  ElementSelector 
} from './types';
import type { DomTreeResult, ElementInfo } from '../types';
import { logger } from '../utils';

// ============================================================================
// CONSTANTS
// ============================================================================

const MAX_TEXT_LENGTH = 50;
const MAX_ELEMENTS = 25;  // Top N elements to send to LLM
const MAX_HREF_LENGTH = 60;

// Elements to completely ignore
const IGNORED_TAGS = new Set([
  'script', 'style', 'noscript', 'meta', 'link', 'br', 'hr', 'wbr',
  'template', 'slot', 'svg', 'path', 'g', 'defs', 'clippath'
]);

// Page type detection patterns
const PAGE_TYPE_PATTERNS: { type: PageType; patterns: RegExp[] }[] = [
  { type: 'login', patterns: [/login|signin|sign.in/i] },
  { type: 'signup', patterns: [/signup|sign.up|register|create.account/i] },
  { type: 'search', patterns: [/search(?!.*results)/i] },
  { type: 'search-results', patterns: [/search.*results|results.*for|q=/i] },
  { type: 'checkout', patterns: [/checkout|payment|cart|basket/i] },
  { type: 'profile', patterns: [/profile|account|my.account/i] },
  { type: 'settings', patterns: [/settings|preferences|configuration/i] },
  { type: 'dashboard', patterns: [/dashboard|overview|home/i] },
  { type: 'error', patterns: [/404|error|not.found|forbidden/i] },
];

// ============================================================================
// PERCEPTION CLASS
// ============================================================================

export class Perception {
  private cachedSummary: PageSummary | null = null;
  private cachedUrl: string | null = null;

  /**
   * Main perception method - compresses DOM and generates summary
   */
  async perceive(
    domTree: DomTreeResult,
    taskHint?: string
  ): Promise<PerceptionResult> {
    const startTime = performance.now();
    
    // Check if we need to regenerate summary (URL changed)
    const urlChanged = this.cachedUrl !== domTree.url;
    if (urlChanged) {
      this.cachedSummary = this.generatePageSummary(domTree);
      this.cachedUrl = domTree.url;
      logger.browser('Page summary regenerated for:', domTree.url);
    }

    // Filter and compress elements
    const { elements, elementMap } = this.compressElements(
      domTree.elements,
      taskHint
    );

    // Estimate tokens
    const tokenEstimate = this.estimateTokens(elements, this.cachedSummary!);

    const duration = performance.now() - startTime;
    logger.browser(`Perception completed in ${duration.toFixed(0)}ms, ${elements.length} elements, ~${tokenEstimate} tokens`);

    return {
      summary: this.cachedSummary!,
      elements,
      elementMap,
      viewport: {
        width: domTree.viewport?.width ?? 1920,
        height: domTree.viewport?.height ?? 1080,
        scrollY: domTree.viewport?.scrollY ?? 0,
        scrollHeight: domTree.viewport?.scrollHeight ?? 0,
      },
      tokenEstimate,
    };
  }

  /**
   * Generate page summary - only called on URL change
   */
  private generatePageSummary(domTree: DomTreeResult): PageSummary {
    const { url, title, elements } = domTree;

    // Detect page type
    const pageType = this.detectPageType(url, title, elements);

    // Find landmarks
    const landmarks = this.detectLandmarks(elements);

    // Detect forms
    const forms = this.detectForms(elements);

    // Generate description
    const description = this.generateDescription(pageType, title, landmarks, forms);

    return {
      url,
      title: title.substring(0, 100),
      type: pageType,
      description,
      landmarks,
      forms,
      cachedAt: Date.now(),
    };
  }

  /**
   * Detect page type from URL, title, and content
   */
  private detectPageType(url: string, title: string, elements: ElementInfo[]): PageType {
    const textToCheck = `${url} ${title}`.toLowerCase();

    for (const { type, patterns } of PAGE_TYPE_PATTERNS) {
      if (patterns.some(p => p.test(textToCheck))) {
        return type;
      }
    }

    // Content-based detection
    const hasLoginForm = elements.some(e => 
      e.attributes.type === 'password' || 
      e.text?.toLowerCase().includes('password')
    );
    if (hasLoginForm) return 'login';

    const hasSearchInput = elements.some(e =>
      e.attributes.type === 'search' ||
      e.attributes.name?.includes('search') ||
      e.attributes.placeholder?.toLowerCase().includes('search')
    );
    if (hasSearchInput && elements.length < 30) return 'search';

    // Check for list-like content
    const linkCount = elements.filter(e => e.type === 'link').length;
    if (linkCount > 10) return 'list';

    // Check for article content
    const hasArticle = elements.some(e => 
      e.tagName === 'ARTICLE' || 
      e.attributes.role === 'article'
    );
    if (hasArticle) return 'article';

    return 'unknown';
  }

  /**
   * Detect semantic landmarks
   */
  private detectLandmarks(elements: ElementInfo[]): string[] {
    const landmarks: Set<string> = new Set();

    for (const el of elements) {
      const role = el.attributes.role?.toLowerCase();
      const tag = el.tagName.toLowerCase();

      if (role === 'banner' || tag === 'header') landmarks.add('header');
      if (role === 'navigation' || tag === 'nav') landmarks.add('nav');
      if (role === 'main' || tag === 'main') landmarks.add('main');
      if (role === 'contentinfo' || tag === 'footer') landmarks.add('footer');
      if (role === 'complementary' || tag === 'aside') landmarks.add('aside');
      if (role === 'search') landmarks.add('search');
      if (role === 'form' || tag === 'form') landmarks.add('form');
    }

    return Array.from(landmarks);
  }

  /**
   * Detect and summarize forms
   */
  private detectForms(elements: ElementInfo[]): FormSummary[] {
    const forms: FormSummary[] = [];
    const inputs = elements.filter(e => 
      e.type === 'input' || 
      e.tagName === 'SELECT' || 
      e.tagName === 'TEXTAREA'
    );

    if (inputs.length === 0) return forms;

    // Group inputs by proximity (simplified)
    const fields = inputs.map(e => 
      e.attributes.placeholder || 
      e.attributes.name || 
      e.attributes.type || 
      'field'
    ).filter(Boolean) as string[];

    const submitButton = elements.find(e => 
      e.type === 'button' && 
      (e.attributes.type === 'submit' || 
       e.text?.toLowerCase().match(/submit|login|sign|search|send/))
    );

    forms.push({
      fields: fields.slice(0, 5),
      submitButton: submitButton?.text?.substring(0, 30),
    });

    return forms;
  }

  /**
   * Generate human-readable description
   */
  private generateDescription(
    pageType: PageType,
    title: string,
    landmarks: string[],
    forms: FormSummary[]
  ): string {
    const parts: string[] = [];

    // Page type description
    const typeDescriptions: Record<PageType, string> = {
      'login': 'Login page',
      'signup': 'Registration/signup page',
      'search': 'Search page',
      'search-results': 'Search results page',
      'article': 'Article/content page',
      'list': 'List/catalog page',
      'form': 'Form page',
      'checkout': 'Checkout/payment page',
      'profile': 'User profile page',
      'settings': 'Settings page',
      'dashboard': 'Dashboard/home page',
      'error': 'Error page',
      'unknown': 'Web page',
    };

    parts.push(`${typeDescriptions[pageType]}: "${title.substring(0, 50)}"`);

    if (landmarks.length > 0) {
      parts.push(`Sections: ${landmarks.join(', ')}`);
    }

    if (forms.length > 0 && forms[0].fields.length > 0) {
      parts.push(`Form fields: ${forms[0].fields.join(', ')}`);
    }

    return parts.join('. ');
  }

  /**
   * Compress and filter elements for token efficiency
   */
  private compressElements(
    elements: ElementInfo[],
    taskHint?: string
  ): { elements: CompressedElement[]; elementMap: ElementMap } {
    const elementMap: ElementMap = {
      byId: new Map(),
      bySelector: new Map(),
    };

    // Filter out ignored elements and invisible elements
    const filtered = elements.filter(el => {
      const tag = el.tagName.toLowerCase();
      if (IGNORED_TAGS.has(tag)) return false;
      if (!el.isInViewport) return false;
      if (el.rect.width === 0 || el.rect.height === 0) return false;
      return true;
    });

    // Score elements by relevance
    const scored = filtered.map(el => ({
      element: el,
      score: this.scoreElement(el, taskHint),
    }));

    // Sort by score and take top N
    scored.sort((a, b) => b.score - a.score);
    const topElements = scored.slice(0, MAX_ELEMENTS);

    // Compress and create mappings
    const compressed: CompressedElement[] = topElements.map((item, index) => {
      const el = item.element;
      const id = `e${index}`;

      // Store mapping
      const selector: ElementSelector = {
        xpath: el.xpath,
        index: el.index,
      };
      elementMap.byId.set(id, selector);
      elementMap.bySelector.set(el.xpath, id);

      // Determine landmark
      const landmark = this.getElementLandmark(el);

      return {
        id,
        tag: this.simplifyTag(el),
        text: this.truncateText(el.text || '', MAX_TEXT_LENGTH),
        role: el.attributes.role || undefined,
        type: el.attributes.type || undefined,
        placeholder: el.attributes.placeholder ? 
          this.truncateText(el.attributes.placeholder, 30) : undefined,
        href: el.attributes.href ? 
          this.simplifyHref(el.attributes.href) : undefined,
        disabled: el.attributes.class?.includes('disabled') || undefined,
        rect: el.rect,
        landmark,
      };
    });

    return { elements: compressed, elementMap };
  }

  /**
   * Score element relevance (higher = more important)
   */
  private scoreElement(el: ElementInfo, taskHint?: string): number {
    let score = 0;

    // Base scores by type
    if (el.type === 'button') score += 10;
    if (el.type === 'link') score += 8;
    if (el.type === 'input') score += 12;
    if (el.type === 'select') score += 10;

    // Boost for interactive attributes
    if (el.attributes.type === 'submit') score += 15;
    if (el.attributes.type === 'search') score += 12;
    if (el.attributes.role === 'button') score += 8;

    // Boost for meaningful text
    if (el.text && el.text.length > 2) score += 5;
    if (el.text && el.text.length > 10) score += 3;

    // Boost for identifiable elements
    if (el.attributes.id) score += 3;
    if (el.attributes.name) score += 2;

    // Task relevance (if hint provided)
    if (taskHint && el.text) {
      const taskWords = taskHint.toLowerCase().split(/\s+/);
      const elText = el.text.toLowerCase();
      for (const word of taskWords) {
        if (word.length > 2 && elText.includes(word)) {
          score += 20;
        }
      }
    }

    // Viewport priority (elements higher on page)
    if (el.rect.y < 300) score += 5;
    if (el.rect.y < 600) score += 3;

    // Size matters (larger elements often more important)
    const area = el.rect.width * el.rect.height;
    if (area > 5000) score += 3;
    if (area > 10000) score += 2;

    return score;
  }

  /**
   * Simplify tag name for token efficiency
   */
  private simplifyTag(el: ElementInfo): string {
    const tag = el.tagName.toLowerCase();
    
    // Map to simplified types
    if (tag === 'a') return 'link';
    if (tag === 'button' || el.attributes.role === 'button') return 'button';
    if (tag === 'input') {
      const type = el.attributes.type?.toLowerCase() || 'text';
      if (type === 'submit') return 'submit-btn';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'password') return 'password';
      if (type === 'email') return 'email-input';
      if (type === 'search') return 'search-input';
      return 'input';
    }
    if (tag === 'select') return 'dropdown';
    if (tag === 'textarea') return 'textarea';
    if (tag === 'img') return 'image';
    
    return tag;
  }

  /**
   * Truncate text intelligently
   */
  private truncateText(text: string, maxLength: number): string {
    // Clean whitespace
    const cleaned = text.replace(/\s+/g, ' ').trim();
    
    if (cleaned.length <= maxLength) return cleaned;
    
    // Truncate at word boundary
    const truncated = cleaned.substring(0, maxLength);
    const lastSpace = truncated.lastIndexOf(' ');
    
    if (lastSpace > maxLength * 0.7) {
      return truncated.substring(0, lastSpace) + '...';
    }
    
    return truncated + '...';
  }

  /**
   * Simplify href for token efficiency
   */
  private simplifyHref(href: string): string {
    if (!href || href === '#') return '';
    
    try {
      const url = new URL(href, 'http://example.com');
      
      // For external links, show domain only
      if (!href.startsWith('/') && !href.startsWith('#')) {
        return url.hostname.substring(0, MAX_HREF_LENGTH);
      }
      
      // For internal links, show path
      const path = url.pathname + url.search;
      if (path.length > MAX_HREF_LENGTH) {
        return path.substring(0, MAX_HREF_LENGTH) + '...';
      }
      return path;
    } catch {
      return href.substring(0, MAX_HREF_LENGTH);
    }
  }

  /**
   * Determine which landmark an element belongs to
   */
  private getElementLandmark(el: ElementInfo): string | undefined {
    // This would ideally check parent elements, but we have limited info
    // Use position-based heuristics
    if (el.rect.y < 100) return 'header';
    if (el.rect.y > 800) return 'footer';
    return undefined;
  }

  /**
   * Estimate token count for the perception output
   */
  private estimateTokens(elements: CompressedElement[], summary: PageSummary): number {
    // Rough estimation: ~4 chars per token
    let chars = 0;
    
    // Summary
    chars += summary.description.length + summary.title.length + 50;
    
    // Elements (format: "[e0] button: "Click me" (type=submit)")
    for (const el of elements) {
      chars += 10; // ID and formatting
      chars += el.tag.length + 5;
      chars += (el.text?.length || 0) + 5;
      if (el.type) chars += el.type.length + 8;
      if (el.placeholder) chars += el.placeholder.length + 15;
      if (el.href) chars += el.href.length + 8;
    }
    
    return Math.ceil(chars / 4);
  }

  /**
   * Get element by ID from the map
   */
  getElementById(id: string, elementMap: ElementMap): ElementSelector | undefined {
    return elementMap.byId.get(id);
  }

  /**
   * Format compressed elements for prompt
   */
  formatForPrompt(perception: PerceptionResult): string {
    const lines: string[] = [];
    
    // Page summary
    lines.push(`## Page: ${perception.summary.type}`);
    lines.push(perception.summary.description);
    lines.push('');
    
    // Group by landmark if available
    const byLandmark = new Map<string, CompressedElement[]>();
    const noLandmark: CompressedElement[] = [];
    
    for (const el of perception.elements) {
      if (el.landmark) {
        const group = byLandmark.get(el.landmark) || [];
        group.push(el);
        byLandmark.set(el.landmark, group);
      } else {
        noLandmark.push(el);
      }
    }
    
    // Output by groups
    lines.push('## Elements');
    
    for (const [landmark, elements] of byLandmark) {
      lines.push(`### ${landmark}`);
      for (const el of elements) {
        lines.push(this.formatElement(el));
      }
    }
    
    if (noLandmark.length > 0) {
      if (byLandmark.size > 0) lines.push('### main');
      for (const el of noLandmark) {
        lines.push(this.formatElement(el));
      }
    }
    
    return lines.join('\n');
  }

  /**
   * Format single element for prompt
   */
  private formatElement(el: CompressedElement): string {
    const parts: string[] = [`[${el.id}]`, el.tag];
    
    if (el.text) {
      parts.push(`"${el.text}"`);
    }
    
    const attrs: string[] = [];
    if (el.type) attrs.push(`type=${el.type}`);
    if (el.placeholder) attrs.push(`placeholder="${el.placeholder}"`);
    if (el.href) attrs.push(`href=${el.href}`);
    if (el.disabled) attrs.push('disabled');
    if (el.checked) attrs.push('checked');
    
    if (attrs.length > 0) {
      parts.push(`(${attrs.join(', ')})`);
    }
    
    return parts.join(' ');
  }

  /**
   * Clear cached summary (call when needed)
   */
  clearCache(): void {
    this.cachedSummary = null;
    this.cachedUrl = null;
  }
}

// Export singleton instance
export const perception = new Perception();

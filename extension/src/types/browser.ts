/**
 * Browser automation types
 */

export interface ElementInfo {
  index: number;
  tagName: string;
  type: 'button' | 'link' | 'input' | 'select' | 'other';
  text: string;
  xpath: string;
  attributes: {
    id: string | null;
    class: string | null;
    href: string | null;
    type: string | null;
    name: string | null;
    value: string | null;
    placeholder: string | null;
    role: string | null;
  };
  rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  isInViewport: boolean;
}

export interface DomTreeResult {
  url: string;
  title: string;
  elements: ElementInfo[];
  timestamp: number;
  viewport?: {
    width: number;
    height: number;
    scrollY: number;
    scrollHeight: number;
  };
}

export interface PageState {
  domTree: DomTreeResult | null;
  screenshot: string | null;
  tabId: number;
  url: string;
  title: string;
}

export interface BrowserAction {
  name: string;
  params: Record<string, unknown>;
}

export interface ActionResult {
  success: boolean;
  message: string;
  data?: unknown;
}

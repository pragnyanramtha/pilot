/**
 * Debug Logger - Only logs when DEV_MODE is enabled
 * Set DEV_MODE to false to disable all console logs
 */

const DEV_MODE = true; // Set to false to disable all logs

type LogLevel = 'info' | 'warn' | 'error' | 'debug' | 'action' | 'agent' | 'browser';

const LOG_COLORS: Record<LogLevel, string> = {
  info: '#3b82f6',    // blue
  warn: '#f59e0b',    // amber
  error: '#ef4444',   // red
  debug: '#8b5cf6',   // purple
  action: '#10b981',  // green
  agent: '#ec4899',   // pink
  browser: '#06b6d4', // cyan
};

const LOG_ICONS: Record<LogLevel, string> = {
  info: 'ℹ️',
  warn: '⚠️',
  error: '❌',
  debug: '🔍',
  action: '⚡',
  agent: '🤖',
  browser: '🌐',
};

class Logger {
  private prefix = '[GroqAgent]';

  private log(level: LogLevel, message: string, ...args: unknown[]) {
    if (!DEV_MODE) return;

    const color = LOG_COLORS[level];
    const icon = LOG_ICONS[level];
    const timestamp = new Date().toLocaleTimeString();

    console.log(
      `%c${icon} ${this.prefix} [${timestamp}] ${message}`,
      `color: ${color}; font-weight: bold;`,
      ...args
    );
  }

  info(message: string, ...args: unknown[]) {
    this.log('info', message, ...args);
  }

  warn(message: string, ...args: unknown[]) {
    this.log('warn', message, ...args);
  }

  error(message: string, ...args: unknown[]) {
    this.log('error', message, ...args);
  }

  debug(message: string, ...args: unknown[]) {
    this.log('debug', message, ...args);
  }

  action(message: string, ...args: unknown[]) {
    this.log('action', message, ...args);
  }

  agent(message: string, ...args: unknown[]) {
    this.log('agent', message, ...args);
  }

  browser(message: string, ...args: unknown[]) {
    this.log('browser', message, ...args);
  }

  // Group logs together
  group(label: string) {
    if (!DEV_MODE) return;
    console.group(`%c${this.prefix} ${label}`, 'color: #6366f1; font-weight: bold;');
  }

  groupEnd() {
    if (!DEV_MODE) return;
    console.groupEnd();
  }

  // Table for structured data
  table(data: unknown) {
    if (!DEV_MODE) return;
    console.table(data);
  }

  // Time tracking
  time(label: string) {
    if (!DEV_MODE) return;
    console.time(`${this.prefix} ${label}`);
  }

  timeEnd(label: string) {
    if (!DEV_MODE) return;
    console.timeEnd(`${this.prefix} ${label}`);
  }
}

export const logger = new Logger();
export { DEV_MODE };

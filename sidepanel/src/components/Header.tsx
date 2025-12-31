import React from 'react';
import { clsx } from 'clsx';
import { Bot, Settings, Trash2, Moon, Sun } from 'lucide-react';

interface HeaderProps {
  onSettingsClick: () => void;
  onClearClick: () => void;
  isDark: boolean;
  onThemeToggle: () => void;
  isConnected: boolean;
}

export function Header({
  onSettingsClick,
  onClearClick,
  isDark,
  onThemeToggle,
  isConnected,
}: HeaderProps) {
  return (
    <div className="glass border-b border-gray-200 dark:border-dark-border px-4 py-3">
      <div className="flex items-center justify-between">
        {/* Logo */}
        <div className="flex items-center gap-2">
          <div className="relative">
            <div
              className={clsx(
                'w-9 h-9 rounded-xl flex items-center justify-center',
                'bg-gradient-to-br from-primary-500 to-primary-600',
                'shadow-lg shadow-primary-500/30'
              )}
            >
              <Bot className="w-5 h-5 text-white" />
            </div>
            {/* Connection indicator */}
            <div
              className={clsx(
                'absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-dark-card',
                isConnected ? 'bg-green-500' : 'bg-red-500'
              )}
            />
          </div>
          <div>
            <h1 className="font-bold text-gray-800 dark:text-gray-100 text-sm">
              Groq Agent
            </h1>
            <p className="text-[10px] text-gray-500 dark:text-gray-400">
              Browser Automation
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1">
          <button
            onClick={onThemeToggle}
            className={clsx(
              'p-2 rounded-lg transition-colors',
              'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
              'hover:bg-gray-100 dark:hover:bg-dark-hover'
            )}
            title={isDark ? 'Light mode' : 'Dark mode'}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={onClearClick}
            className={clsx(
              'p-2 rounded-lg transition-colors',
              'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
              'hover:bg-gray-100 dark:hover:bg-dark-hover'
            )}
            title="Clear chat"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            onClick={onSettingsClick}
            className={clsx(
              'p-2 rounded-lg transition-colors',
              'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
              'hover:bg-gray-100 dark:hover:bg-dark-hover'
            )}
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

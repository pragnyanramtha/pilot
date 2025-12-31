import React from 'react';
import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';

interface ProgressBarProps {
  current: number;
  max: number;
  isRunning: boolean;
}

export function ProgressBar({ current, max, isRunning }: ProgressBarProps) {
  if (!isRunning) return null;

  const progress = Math.min((current / max) * 100, 100);

  return (
    <div className="px-4 py-2 border-b border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <Loader2 className="w-3 h-3 animate-spin text-primary-500" />
          <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
            Step {current} of {max}
          </span>
        </div>
        <span className="text-xs text-gray-500">{Math.round(progress)}%</span>
      </div>
      <div className="h-1.5 bg-gray-200 dark:bg-dark-hover rounded-full overflow-hidden">
        <div
          className={clsx(
            'h-full rounded-full transition-all duration-500 ease-out',
            'bg-gradient-to-r from-primary-500 to-primary-400'
          )}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

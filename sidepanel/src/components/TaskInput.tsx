import React, { useState, useRef, useEffect } from 'react';
import { clsx } from 'clsx';
import { Send, Square, Loader2 } from 'lucide-react';

interface TaskInputProps {
  onSubmit: (task: string) => void;
  onCancel: () => void;
  isRunning: boolean;
  disabled?: boolean;
}

export function TaskInput({ onSubmit, onCancel, isRunning, disabled }: TaskInputProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 150)}px`;
    }
  }, [value]);

  const handleSubmit = () => {
    const trimmed = value.trim();
    if (trimmed && !isRunning && !disabled) {
      onSubmit(trimmed);
      setValue('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="glass border-t border-gray-200 dark:border-dark-border p-3">
      <div className="flex items-end gap-2">
        {/* Input */}
        <div className="flex-1 relative">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isRunning
                ? 'Task in progress...'
                : 'Describe what you want to do...'
            }
            disabled={isRunning || disabled}
            rows={1}
            className={clsx(
              'w-full resize-none rounded-xl px-4 py-3 pr-12',
              'bg-gray-100 dark:bg-dark-card',
              'border border-transparent',
              'focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20',
              'outline-none transition-all duration-200',
              'text-gray-800 dark:text-gray-200',
              'placeholder:text-gray-400 dark:placeholder:text-gray-500',
              'disabled:opacity-50 disabled:cursor-not-allowed'
            )}
          />

          {/* Character count */}
          {value.length > 100 && (
            <span className="absolute bottom-2 right-14 text-[10px] text-gray-400">
              {value.length}
            </span>
          )}
        </div>

        {/* Submit/Cancel button */}
        {isRunning ? (
          <button
            onClick={onCancel}
            className={clsx(
              'flex-shrink-0 w-10 h-10 rounded-xl',
              'bg-red-500 hover:bg-red-600',
              'text-white',
              'flex items-center justify-center',
              'transition-colors duration-200',
              'shadow-lg shadow-red-500/25'
            )}
            title="Cancel task"
          >
            <Square className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={handleSubmit}
            disabled={!value.trim() || disabled}
            className={clsx(
              'flex-shrink-0 w-10 h-10 rounded-xl',
              'bg-primary-500 hover:bg-primary-600',
              'disabled:bg-gray-300 dark:disabled:bg-dark-hover',
              'disabled:cursor-not-allowed',
              'text-white disabled:text-gray-400',
              'flex items-center justify-center',
              'transition-all duration-200',
              'shadow-lg shadow-primary-500/25 disabled:shadow-none'
            )}
            title="Send task"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Example prompts */}
      {!isRunning && !value && (
        <div className="mt-2 flex flex-wrap gap-1">
          {[
            'Search Google for...',
            'Click the login button',
            'Fill out the form',
          ].map((example) => (
            <button
              key={example}
              onClick={() => setValue(example)}
              className={clsx(
                'text-xs px-2 py-1 rounded-lg',
                'bg-gray-100 dark:bg-dark-hover',
                'text-gray-500 dark:text-gray-400',
                'hover:bg-gray-200 dark:hover:bg-dark-border',
                'transition-colors duration-150'
              )}
            >
              {example}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

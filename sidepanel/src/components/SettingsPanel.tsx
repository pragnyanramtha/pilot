import React, { useState } from 'react';
import { clsx } from 'clsx';
import { Settings as SettingsIcon, X, Eye, EyeOff, Check } from 'lucide-react';
import type { Settings } from '../types';

interface SettingsPanelProps {
  settings: Settings;
  onSave: (settings: Settings) => void;
  onClose: () => void;
}

export function SettingsPanel({ settings, onSave, onClose }: SettingsPanelProps) {
  const [localSettings, setLocalSettings] = useState<Settings>(settings);
  const [showApiKey, setShowApiKey] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    onSave(localSettings);
    setSaved(true);
    // Auto-close settings after a short delay to show "Saved!" feedback
    setTimeout(() => {
      onClose();
    }, 800);
  };

  const modelOptions = [
    { value: 'moonshotai/kimi-k2-instruct-0905', label: 'Kimi K2 Instruct (Best)' },
    { value: 'meta-llama/llama-4-maverick-17b-128e-instruct', label: 'Llama 4 Maverick 17B' },
    { value: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B' },
    { value: 'qwen/qwen3-32b', label: 'Qwen 3 32B' },
    { value: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B' },
    { value: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B (Fast)' },
  ];

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 animate-fade-in">
      <div className="bg-white dark:bg-dark-card rounded-2xl w-full max-w-md mx-4 shadow-2xl animate-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-dark-border">
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-gray-500" />
            <h2 className="font-semibold text-gray-800 dark:text-gray-200">Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-gray-100 dark:hover:bg-dark-hover rounded-lg transition-colors"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4">
          {/* API Key */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Groq API Key
            </label>
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={localSettings.groqApiKey}
                onChange={(e) =>
                  setLocalSettings({ ...localSettings, groqApiKey: e.target.value })
                }
                placeholder="gsk_..."
                className={clsx(
                  'w-full px-3 py-2 pr-10 rounded-lg',
                  'bg-gray-100 dark:bg-dark-bg',
                  'border border-gray-200 dark:border-dark-border',
                  'focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20',
                  'outline-none transition-all',
                  'text-gray-800 dark:text-gray-200',
                  'placeholder:text-gray-400'
                )}
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              Get your API key from{' '}
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary-500 hover:underline"
              >
                console.groq.com
              </a>
            </p>
          </div>

          {/* Model */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Model
            </label>
            <select
              value={localSettings.modelName}
              onChange={(e) =>
                setLocalSettings({ ...localSettings, modelName: e.target.value })
              }
              className={clsx(
                'w-full px-3 py-2 rounded-lg',
                'bg-gray-100 dark:bg-dark-bg',
                'border border-gray-200 dark:border-dark-border',
                'focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20',
                'outline-none transition-all',
                'text-gray-800 dark:text-gray-200'
              )}
            >
              {modelOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Max Steps */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Max Steps: {localSettings.maxSteps}
            </label>
            <input
              type="range"
              min="5"
              max="50"
              value={localSettings.maxSteps}
              onChange={(e) =>
                setLocalSettings({ ...localSettings, maxSteps: parseInt(e.target.value) })
              }
              className="w-full accent-primary-500"
            />
            <div className="flex justify-between text-xs text-gray-400">
              <span>5</span>
              <span>50</span>
            </div>
          </div>

          {/* Show Highlights */}
          <div className="flex items-center justify-between">
            <div>
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Show Element Highlights
              </label>
              <p className="text-xs text-gray-500">
                Display numbered labels on interactive elements
              </p>
            </div>
            <button
              onClick={() =>
                setLocalSettings({
                  ...localSettings,
                  showHighlights: !localSettings.showHighlights,
                })
              }
              className={clsx(
                'w-12 h-6 rounded-full transition-colors duration-200',
                localSettings.showHighlights
                  ? 'bg-primary-500'
                  : 'bg-gray-300 dark:bg-dark-hover'
              )}
            >
              <div
                className={clsx(
                  'w-5 h-5 bg-white rounded-full shadow transition-transform duration-200',
                  localSettings.showHighlights ? 'translate-x-6' : 'translate-x-0.5'
                )}
              />
            </button>
          </div>

          {/* Theme */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Theme
            </label>
            <div className="flex gap-2">
              {(['light', 'dark', 'system'] as const).map((theme) => (
                <button
                  key={theme}
                  onClick={() => setLocalSettings({ ...localSettings, theme })}
                  className={clsx(
                    'flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all',
                    localSettings.theme === theme
                      ? 'bg-primary-500 text-white'
                      : 'bg-gray-100 dark:bg-dark-bg text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-dark-hover'
                  )}
                >
                  {theme.charAt(0).toUpperCase() + theme.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-gray-200 dark:border-dark-border">
          <button
            onClick={handleSave}
            className={clsx(
              'w-full py-2 px-4 rounded-xl font-medium transition-all duration-200',
              'flex items-center justify-center gap-2',
              saved
                ? 'bg-green-500 text-white'
                : 'bg-primary-500 hover:bg-primary-600 text-white shadow-lg shadow-primary-500/25'
            )}
          >
            {saved ? (
              <>
                <Check className="w-4 h-4" />
                Saved!
              </>
            ) : (
              'Save Settings'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

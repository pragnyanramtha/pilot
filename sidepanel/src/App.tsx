import React, { useState, useEffect } from 'react';
import { clsx } from 'clsx';
import { useBackgroundConnection } from './hooks';
import { Header, ChatList, TaskInput, ProgressBar, SettingsPanel } from './components';

// Error fallback component
function ErrorDisplay({ error }: { error: string }) {
  return (
    <div className="h-full flex items-center justify-center bg-white p-4">
      <div className="text-center">
        <h1 className="text-xl font-bold text-red-500 mb-2">Error</h1>
        <p className="text-gray-600">{error}</p>
      </div>
    </div>
  );
}

export default function App() {
  const [hookError, setHookError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [isDark, setIsDark] = useState(false);
  
  // Always call hook unconditionally
  const hookResult = useBackgroundConnection();

  const {
    isConnected,
    isReconnecting,
    connectionError,
    settings,
    messages,
    taskState,
    sendTask,
    cancelTask,
    saveSettings,
    clearMessages,
    reconnect,
  } = hookResult;

  // Handle theme
  useEffect(() => {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    
    if (settings.theme === 'dark' || (settings.theme === 'system' && prefersDark)) {
      setIsDark(true);
      document.documentElement.classList.add('dark');
    } else {
      setIsDark(false);
      document.documentElement.classList.remove('dark');
    }
  }, [settings.theme]);

  // Show error if hook failed
  if (hookError) {
    return <ErrorDisplay error={hookError} />;
  }

  const toggleTheme = () => {
    const newTheme = isDark ? 'light' : 'dark';
    saveSettings({ ...settings, theme: newTheme });
  };

  // Check if API key is set
  const hasApiKey = !!settings.groqApiKey;

  return (
    <div
      className={clsx(
        'h-full flex flex-col',
        'bg-white dark:bg-dark-bg',
        'text-gray-900 dark:text-gray-100'
      )}
    >
      {/* Header */}
      <Header
        onSettingsClick={() => setShowSettings(true)}
        onClearClick={clearMessages}
        isDark={isDark}
        onThemeToggle={toggleTheme}
        isConnected={isConnected}
      />

      {/* Progress bar */}
      <ProgressBar
        current={taskState.currentStep}
        max={taskState.maxSteps}
        isRunning={taskState.isRunning}
      />

      {/* Connection status banner */}
      {(isReconnecting || connectionError) && (
        <div className={clsx(
          'mx-4 mt-3 p-3 rounded-xl border',
          isReconnecting 
            ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800'
            : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
        )}>
          <div className="flex items-center justify-between">
            <p className={clsx(
              'text-sm',
              isReconnecting 
                ? 'text-blue-800 dark:text-blue-200'
                : 'text-red-800 dark:text-red-200'
            )}>
              {isReconnecting ? '🔄 ' : '⚠️ '}
              {connectionError?.message || 'Reconnecting...'}
            </p>
            {!isReconnecting && connectionError && (
              <button
                onClick={reconnect}
                className="text-sm font-medium text-red-600 dark:text-red-400 hover:underline"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      )}

      {/* API Key warning */}
      {!hasApiKey && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
          <p className="text-sm text-amber-800 dark:text-amber-200">
            ⚠️ Please configure your Groq API key in{' '}
            <button
              onClick={() => setShowSettings(true)}
              className="font-medium underline hover:no-underline"
            >
              settings
            </button>{' '}
            to get started.
          </p>
        </div>
      )}

      {/* Chat messages */}
      <ChatList messages={messages} />

      {/* Input */}
      <TaskInput
        onSubmit={sendTask}
        onCancel={cancelTask}
        isRunning={taskState.isRunning}
        disabled={!hasApiKey || !isConnected}
      />

      {/* Settings modal */}
      {showSettings && (
        <SettingsPanel
          settings={settings}
          onSave={saveSettings}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

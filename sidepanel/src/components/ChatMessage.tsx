import React from 'react';
import { clsx } from 'clsx';
import { CheckCircle, XCircle, Loader2, Bot, User, Zap, Info } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import type { ChatMessage } from '../types';

interface ChatMessageItemProps {
  message: ChatMessage;
}

export function ChatMessageItem({ message }: ChatMessageItemProps) {
  const getIcon = () => {
    switch (message.type) {
      case 'user':
        return <User className="w-4 h-4" />;
      case 'agent':
        return <Bot className="w-4 h-4" />;
      case 'action':
        return <Zap className="w-4 h-4" />;
      case 'system':
        return <Info className="w-4 h-4" />;
    }
  };

  const getStatusIcon = () => {
    switch (message.status) {
      case 'pending':
        return <Loader2 className="w-3 h-3 animate-spin text-yellow-500" />;
      case 'success':
        return <CheckCircle className="w-3 h-3 text-green-500" />;
      case 'error':
        return <XCircle className="w-3 h-3 text-red-500" />;
      default:
        return null;
    }
  };

  const bgColors = {
    user: 'bg-primary-500 text-white',
    agent: 'bg-gray-100 dark:bg-dark-card text-gray-800 dark:text-gray-200',
    action: 'bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800',
    system: 'bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800',
  };

  const isUser = message.type === 'user';

  return (
    <div
      className={clsx(
        'flex gap-2 animate-slide-up',
        isUser ? 'flex-row-reverse' : 'flex-row'
      )}
    >
      {/* Avatar */}
      <div
        className={clsx(
          'flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center',
          isUser
            ? 'bg-primary-500 text-white'
            : 'bg-gray-200 dark:bg-dark-hover text-gray-600 dark:text-gray-400'
        )}
      >
        {getIcon()}
      </div>

      {/* Message bubble */}
      <div
        className={clsx(
          'max-w-[85%] rounded-2xl px-4 py-2 text-sm',
          bgColors[message.type],
          isUser ? 'rounded-tr-md' : 'rounded-tl-md'
        )}
      >
        <div className="flex items-start gap-2">
          <div className="flex-1 prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-headings:my-2 prose-ul:my-1 prose-ol:my-1 prose-li:my-0">
            <ReactMarkdown>{message.content}</ReactMarkdown>
          </div>
          {getStatusIcon()}
        </div>

        {/* Timestamp */}
        <div
          className={clsx(
            'text-[10px] mt-1 opacity-60',
            isUser ? 'text-right' : 'text-left'
          )}
        >
          {new Date(message.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </div>
      </div>
    </div>
  );
}

interface ChatListProps {
  messages: ChatMessage[];
}

export function ChatList({ messages }: ChatListProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom on new messages
  React.useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 dark:text-gray-600 p-8">
        <Bot className="w-16 h-16 mb-4 opacity-50" />
        <p className="text-center text-sm">
          Enter a task to get started.
          <br />
          I'll help you automate actions on this page.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-y-auto p-4 space-y-3"
    >
      {messages.map((msg) => (
        <ChatMessageItem key={msg.id} message={msg} />
      ))}
    </div>
  );
}

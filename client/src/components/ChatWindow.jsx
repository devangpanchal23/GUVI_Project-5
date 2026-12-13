import React, { useState, useRef, useEffect } from 'react';
import { sendChat } from '../services/api.js';
import CitationBadge from './CitationBadge.jsx';

/**
 * Renders inline formatting (**bold**, `code`, and clickable [Source N] links).
 */
function renderInline(text, onSourceClick) {
  const tokens = text.split(/(\[Source \d+\]|\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (!token) return null;
    if (/^\[Source \d+\]$/.test(token)) {
      const sourceNum = parseInt(token.match(/\d+/)[0], 10);
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onSourceClick(sourceNum)}
          className="text-blue-600 font-medium hover:underline mx-0.5 cursor-pointer"
        >
          {token}
        </button>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-gray-900">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 mx-0.5 text-xs font-mono bg-gray-100 text-gray-800 rounded"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

/**
 * Formats assistant text into clean paragraphs and bullet/numbered lists.
 */
function FormattedAnswer({ text, onSourceClick }) {
  // Normalize inline `* **Project ...` patterns onto separate lines for readability
  const normalized = text.replace(/\s+\*\s+(?=\*\*)/g, '\n* ');
  const lines = normalized.split('\n');

  const blocks = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: 'list', items: listItems });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      listItems.push(line.replace(/^[-*•]\s+/, ''));
    } else if (/^\d+\.\s+/.test(line)) {
      listItems.push(line.replace(/^\d+\.\s+/, ''));
    } else {
      flushList();
      blocks.push({ type: 'p', text: line });
    }
  }
  flushList();

  return (
    <div className="space-y-2 text-sm leading-relaxed text-gray-800 break-words">
      {blocks.map((block, i) =>
        block.type === 'list' ? (
          <ul key={i} className="list-disc pl-5 space-y-1.5">
            {block.items.map((item, j) => (
              <li key={j}>{renderInline(item, onSourceClick)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{renderInline(block.text, onSourceClick)}</p>
        )
      )}
    </div>
  );
}

export default function ChatWindow({
  selectedDocIds = [],
  documentCount = 0,
  onOpenSidebar,
}) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expandedSource, setExpandedSource] = useState(null);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Auto-resize textarea up to 160px; only enable scroll once max height is reached
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxHeight = 160;
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [question]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!question.trim() || loading) return;

    const trimmed = question.trim();
    const userMessage = {
      id: Date.now().toString(),
      type: 'user',
      text: trimmed,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setQuestion('');
    setLoading(true);

    try {
      const { answer, sources } = await sendChat(trimmed, selectedDocIds);

      const botMessage = {
        id: (Date.now() + 1).toString(),
        type: 'bot',
        text: answer,
        sources,
        timestamp: new Date(),
      };

      setMessages((prev) => [...prev, botMessage]);
    } catch (error) {
      const errorMessage = {
        id: (Date.now() + 1).toString(),
        type: 'bot',
        text: `Error: ${error.message}`,
        sources: [],
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const toggleSource = (msgId, sourceId) => {
    setExpandedSource((prev) =>
      prev?.msgId === msgId && prev?.sourceId === sourceId
        ? null
        : { msgId, sourceId }
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 min-h-0 bg-gray-50/50">
      {/* Sticky Top Header */}
      <header className="flex-shrink-0 sticky top-0 z-10 border-b border-gray-200 px-4 py-3 sm:px-6 bg-white flex justify-between items-center gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 text-xs font-medium flex-shrink-0"
              aria-label="Open documents sidebar"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              <span>Docs</span>
              {documentCount > 0 && (
                <span className="px-1.5 py-0.2 bg-blue-100 text-blue-700 rounded-full text-[11px] font-semibold">
                  {documentCount}
                </span>
              )}
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-gray-900 truncate">
              Ask a Question
            </h2>
            <p className="text-xs text-gray-500 truncate">
              {selectedDocIds.length > 0
                ? `Searching across ${selectedDocIds.length} selected document(s)`
                : 'Searching across all documents'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0 px-2.5 py-1 rounded-full bg-gray-100 border border-gray-200">
          <span
            className={`w-2 h-2 rounded-full ${
              loading ? 'bg-green-500 animate-pulse' : 'bg-emerald-500'
            }`}
          />
          <span className="text-xs font-medium text-gray-700">
            {loading ? 'Processing...' : 'Ready'}
          </span>
        </div>
      </header>

      {/* Independently Scrollable Chat Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto clean-scrollbar px-3 py-4 sm:px-6 sm:py-6">
        <div className="max-w-4xl mx-auto space-y-5 min-h-full flex flex-col">
          {messages.length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-gray-400 text-sm py-12 px-4">
              <p className="text-gray-500 font-medium">
                Ask a question about your uploaded documents to get started.
              </p>
              <div className="flex flex-wrap justify-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => setQuestion('Summarize the key points in my documents')}
                  className="px-3 py-1.5 text-xs bg-white border border-gray-200 rounded-full hover:bg-gray-100 text-gray-600 shadow-sm transition-colors"
                >
                  Summarize key points
                </button>
                <button
                  type="button"
                  onClick={() => setQuestion('What are the main topics covered?')}
                  className="px-3 py-1.5 text-xs bg-white border border-gray-200 rounded-full hover:bg-gray-100 text-gray-600 shadow-sm transition-colors"
                >
                  Main topics
                </button>
                <button
                  type="button"
                  onClick={() => setQuestion('Give me a brief overview of this document')}
                  className="px-3 py-1.5 text-xs bg-white border border-gray-200 rounded-full hover:bg-gray-100 text-gray-600 shadow-sm transition-colors"
                >
                  Document overview
                </button>
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const activeSourceId =
              expandedSource?.msgId === msg.id ? expandedSource.sourceId : null;
            const activeSource = activeSourceId
              ? msg.sources?.find((s) => s.id === activeSourceId)
              : null;
            const timeLabel = new Date(msg.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });

            if (msg.type === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="flex flex-col items-end max-w-[85%] sm:max-w-[75%]">
                    <div className="bg-blue-600 text-white px-4 py-2.5 rounded-2xl rounded-tr-sm shadow-sm text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {msg.text}
                    </div>
                    <span className="text-[11px] text-gray-400 mt-1 px-1">
                      {timeLabel}
                    </span>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex justify-start">
                <div className="flex flex-col items-start max-w-[92%] sm:max-w-[82%]">
                  <div className="w-full bg-white border border-gray-200 p-4 rounded-2xl rounded-tl-sm shadow-sm">
                    <FormattedAnswer
                      text={msg.text}
                      onSourceClick={(sourceNum) => toggleSource(msg.id, sourceNum)}
                    />

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-gray-100">
                        {msg.sources.map((source) => (
                          <CitationBadge
                            key={source.id}
                            id={source.id}
                            fileName={source.fileName}
                            isActive={activeSourceId === source.id}
                            onClick={() => toggleSource(msg.id, source.id)}
                          />
                        ))}
                      </div>
                    )}

                    {activeSource && (
                      <div className="mt-3 bg-blue-50 border border-blue-100 rounded-lg p-3">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-blue-700 font-semibold text-xs flex-shrink-0">
                              [Source {activeSource.id}]
                            </span>
                            <span className="text-xs text-gray-600 truncate">
                              {activeSource.fileName || 'Unknown'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedSource(null)}
                            className="text-xs text-blue-600 hover:underline flex-shrink-0"
                          >
                            Collapse
                          </button>
                        </div>
                        <p className="text-xs sm:text-sm text-gray-700 italic whitespace-pre-wrap break-words">
                          {activeSource.text || ''}
                        </p>
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] text-gray-400 mt-1 px-1">
                    {timeLabel}
                  </span>
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="bg-white border border-gray-200 px-4 py-3 rounded-2xl rounded-tl-sm shadow-sm flex items-center gap-1.5">
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" />
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Sticky Bottom Composer */}
      <footer className="flex-shrink-0 sticky bottom-0 z-10 border-t border-gray-200 px-3 py-3 sm:px-6 sm:py-3.5 bg-white">
        <div className="max-w-4xl mx-auto">
          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-2 rounded-2xl border border-gray-300 bg-gray-50 px-3.5 py-2 shadow-sm transition-all focus-within:bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20"
          >
            <textarea
              ref={textareaRef}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyPress}
              placeholder="Ask a question about your documents..."
              rows={1}
              className="flex-1 resize-none bg-transparent py-1.5 pr-1 text-sm leading-5 text-gray-900 placeholder:text-gray-400 outline-none max-h-40 clean-scrollbar"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="flex-shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-1.5 bg-blue-600 text-white text-sm rounded-xl font-medium disabled:opacity-45 disabled:cursor-not-allowed transition-colors hover:bg-blue-700"
            >
              {loading ? 'Sending...' : 'Ask'}
            </button>
          </form>
          <p className="hidden sm:block text-[11px] text-gray-400 mt-1.5 px-1">
            Press <kbd className="font-sans text-gray-500">Enter</kbd> to send · <kbd className="font-sans text-gray-500">Shift + Enter</kbd> for a new line
          </p>
        </div>
      </footer>
    </div>
  );
}
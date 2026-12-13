import React from 'react';

/**
 * Renders a clickable citation badge that links to a source snippet.
 * @param {Object} props
 * @param {number} props.id - Source number
 * @param {string} props.fileName - Source file name
 * @param {boolean} props.isActive - Whether this source is currently expanded
 * @param {Function} props.onClick - Click handler
 */
export default function CitationBadge({ id, fileName, isActive = false, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full border transition-all ${
        isActive
          ? 'bg-blue-50 text-blue-700 border-blue-200 shadow-sm'
          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
      }`}
    >
      [Source {id}] <span className="truncate max-w-[120px]">{fileName}</span>
    </button>
  );
}
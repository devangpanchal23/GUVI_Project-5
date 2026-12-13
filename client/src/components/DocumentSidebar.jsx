import React, { useState, useEffect, useRef } from 'react';
import { uploadDocument, fetchDocuments, deleteDocument } from '../services/api.js';

/**
 * Sidebar for document upload and management.
 * @param {Object} props
 * @param {Array} props.documents - List of documents
 * @param {Function} props.onDocumentSelect - Called when a document is selected/deselected
 * @param {Array} props.selectedDocIds - Currently selected document IDs
 * @param {Function} props.onUploadSuccess - Called after successful upload
 */
export default function DocumentSidebar({
  documents,
  onDocumentSelect,
  selectedDocIds,
  onUploadSuccess,
  isOpen = false,
  onClose,
}) {
  const [uploading, setUploading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [dragActive, setDragActive] = useState(false);

  const onUploadSuccessRef = useRef(onUploadSuccess);
  onUploadSuccessRef.current = onUploadSuccess;

  useEffect(() => {
    fetchDocuments()
      .then((docs) => {
        onUploadSuccessRef.current(docs);
      })
      .catch((err) => {
        console.error('Failed to load documents:', err);
      });
  }, [refreshKey]);

  const handleDragOver = (e) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setDragActive(false);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (!file.name.toLowerCase().match(/\.(pdf|txt|md)$/)) {
      alert('Only .pdf, .txt, and .md files are allowed');
      return;
    }
    setUploading(true);
    try {
      const result = await uploadDocument(file);
      setRefreshKey((k) => k + 1);
    } catch (error) {
      alert(error.message);
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploading(true);
    try {
      const result = await uploadDocument(file);
      setRefreshKey((k) => k + 1);
      e.target.value = '';
    } catch (error) {
      alert(error.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (docId) => {
    if (!window.confirm(`Delete "${documents.find((d) => d.id === docId)?.fileName}"?`)) return;
    try {
      await deleteDocument(docId);
      setRefreshKey((k) => k + 1);
    } catch (error) {
      alert(error.message);
    }
  };

  const toggleSelection = (docId) => {
    onDocumentSelect(docId);
  };

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 w-72 sm:w-80 md:static md:w-72 lg:w-80 flex-shrink-0 h-full bg-white border-r border-gray-200 flex flex-col overflow-hidden transition-transform duration-200 ease-out md:translate-x-0 ${
        isOpen ? 'translate-x-0 shadow-xl md:shadow-none' : '-translate-x-full'
      } ${dragActive ? 'bg-blue-50 border-blue-200' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Sticky Sidebar Header */}
      <div className="flex-shrink-0 p-4 border-b border-gray-100 bg-white">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-bold text-gray-900">Documents</h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="md:hidden p-1.5 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100"
              aria-label="Close documents sidebar"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500 mb-3">Upload PDF, TXT, or MD files (or drag &amp; drop)</p>

        <label className="block">
          <input
            type="file"
            accept=".pdf,.txt,.md"
            onChange={handleFileChange}
            disabled={uploading}
            className="w-full text-xs sm:text-sm text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs sm:file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer disabled:opacity-50"
          />
        </label>

        {uploading && (
          <div className="mt-3">
            <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600 w-full animate-pulse" />
            </div>
            <p className="text-xs text-blue-600 mt-1">Uploading &amp; indexing...</p>
          </div>
        )}
      </div>

      {/* Independently Scrollable Document List */}
      <div className="flex-1 min-h-0 overflow-y-auto clean-scrollbar p-4 space-y-2.5">
        {documents.length === 0 ? (
          <div className="text-center py-8 text-sm text-gray-400">
            No documents uploaded yet.
          </div>
        ) : (
          documents.map((doc) => {
            const isSelected = selectedDocIds.includes(doc.id);
            return (
              <div
                key={doc.id}
                className={`flex items-center justify-between gap-2 p-3 rounded-xl border cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-white border-gray-200 hover:bg-gray-50 hover:border-gray-300'
                }`}
                onClick={() => toggleSelection(doc.id)}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-2 h-2 flex-shrink-0 rounded-full ${
                        isSelected ? 'bg-blue-500' : 'bg-gray-300'
                      }`}
                    />
                    <span
                      className="text-sm font-medium text-gray-900 truncate"
                      title={doc.fileName}
                    >
                      {doc.fileName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 mt-1 text-xs text-gray-500 pl-4">
                    <span>{doc.chunkCount} chunks</span>
                    <span>•</span>
                    <span>{new Date(doc.uploadDate).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={(e) => {
                      e.stopPropagation();
                      toggleSelection(doc.id);
                    }}
                    className="w-4 h-4 text-blue-600 rounded border-gray-300 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(doc.id);
                    }}
                    className="text-red-500 hover:text-red-700 text-xs font-medium px-1 py-0.5 rounded hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Sidebar Footer */}
      <div className="flex-shrink-0 px-4 py-3 border-t border-gray-200 bg-gray-50/70">
        <p className="text-xs text-gray-500">
          Selected: <span className="font-medium text-gray-700">{selectedDocIds.length}</span> of {documents.length} document(s)
        </p>
      </div>
    </aside>
  );
}
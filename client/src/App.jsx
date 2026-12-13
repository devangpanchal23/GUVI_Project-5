import React, { useState, useEffect, useCallback } from 'react';
import DocumentSidebar from './components/DocumentSidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';

/**
 * Main application layout with document sidebar and chat window.
 */
export default function App() {
  const [documents, setDocuments] = useState([]);
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // When a document is deleted, remove it from selectedDocIds to avoid
  // sending stale IDs to /api/chat
  useEffect(() => {
    setSelectedDocIds((prev) =>
      prev.filter((id) => documents.some((doc) => doc.id === id))
    );
  }, [documents]);

  const toggleDocSelection = useCallback((docId) => {
    setSelectedDocIds((prev) => {
      if (prev.includes(docId)) {
        return prev.filter((id) => id !== docId);
      }
      return [...prev, docId];
    });
  }, []);

  const handleUploadSuccess = useCallback((docs) => {
    setDocuments(docs);
  }, []);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-gray-50">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <DocumentSidebar
        documents={documents}
        onDocumentSelect={toggleDocSelection}
        selectedDocIds={selectedDocIds}
        onUploadSuccess={handleUploadSuccess}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden">
        <ChatWindow
          selectedDocIds={selectedDocIds}
          documentCount={documents.length}
          onOpenSidebar={() => setSidebarOpen(true)}
        />
      </main>
    </div>
  );
}
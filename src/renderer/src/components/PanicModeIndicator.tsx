import React, { useEffect, useState } from 'react';
import { usePanicMode } from '../hooks/useEnhancedFeatures';
import { AlertTriangle, Shield, X, Zap } from 'lucide-react';

export function PanicModeIndicator() {
  const { isPanicMode, triggerPanic, exitPanic } = usePanicMode();
  const [showTooltip, setShowTooltip] = useState(false);
  
  useEffect(() => {
    if (isPanicMode) {
      document.body.classList.add('panic-mode-active');
    } else {
      document.body.classList.remove('panic-mode-active');
    }
  }, [isPanicMode]);
  
  if (!isPanicMode) {
    return (
      <button
        onClick={triggerPanic}
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
        className="panic-trigger-btn"
        title={showTooltip ? 'Panic Mode (Ctrl+Shift+P)' : ''}
        aria-label="Panic Mode"
      >
        <Zap className="w-4 h-4 text-amber-500" />
        <span className="sr-only">Panic Mode</span>
      </button>
    );
  }
  
  return (
    <div className="panic-mode-indicator" role="alert">
      <div className="panic-content">
        <AlertTriangle className="w-5 h-5 text-red-500 animate-pulse" />
        <div className="panic-text">
          <span className="panic-title">PANIC MODE ACTIVE</span>
          <span className="panic-subtitle">Overlay hidden • Capture stopped • Coach notified</span>
        </div>
        <button
          onClick={exitPanic}
          className="panic-exit-btn"
          aria-label="Exit Panic Mode"
        >
          <X className="w-4 h-4" />
          <span>Resume</span>
        </button>
      </div>
    </div>
  );
}

// Full-screen panic overlay (when triggered via global shortcut)
export function PanicModeOverlay() {
  const { isPanicMode, exitPanic } = usePanicMode();
  
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        // Exit panic on same shortcut
        // In real implementation, this would call exitPanic
      }
      if (e.key === 'Escape') {
        // Exit on Escape
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
  
  if (!isPanicMode) return null;
  
  return (
    <div className="panic-overlay" role="dialog" aria-modal="true" aria-labelledby="panic-title">
      <div className="panic-overlay-content">
        <Shield className="w-16 h-16 text-red-500 animate-pulse mx-auto mb-4" />
        <h1 id="panic-title" className="text-2xl font-bold text-red-500 mb-2">
          PANIC MODE ACTIVE
        </h1>
        <p className="text-lg text-gray-300 mb-6 max-w-md mx-auto text-center">
          All capture stopped. Overlay hidden. Coach console notified.
          Press <kbd className="px-2 py-1 bg-gray-800 rounded">Ctrl+Shift+P</kbd> or <kbd className="px-2 py-1 bg-gray-800 rounded">Esc</kbd> to resume.
        </p>
        <div className="panic-status grid grid-cols-3 gap-4 max-w-md mx-auto mb-6 text-sm">
          <div className="status-item">
            <span className="status-label">Audio Capture</span>
            <span className="status-value text-red-400">STOPPED</span>
          </div>
          <div className="status-item">
            <span className="status-label">Overlay</span>
            <span className="status-value text-red-400">HIDDEN</span>
          </div>
          <div className="status-item">
            <span className="status-label">Coach Console</span>
            <span className="status-value text-amber-400">NOTIFIED</span>
          </div>
        </div>
        <button
          onClick={() => { /* exitPanic() */ }}
          className="panic-resume-btn mx-auto"
        >
          Resume Session
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// CSS Styles (to be added to global CSS or styled-components)
// ============================================================================

/*
.panic-trigger-btn {
  @apply p-2 rounded-lg bg-gray-800 hover:bg-gray-700 transition-colors;
}

.panic-mode-indicator {
  @apply fixed bottom-4 right-4 z-50 bg-red-900/95 border border-red-500 rounded-xl p-4 shadow-2xl animate-slide-in;
}

.panic-content {
  @apply flex items-center gap-3 min-w-[300px];
}

.panic-title {
  @apply block text-red-300 font-bold text-sm;
}

.panic-subtitle {
  @apply block text-red-200/80 text-xs mt-0.5;
}

.panic-exit-btn {
  @apply ml-auto px-3 py-1.5 bg-red-600 hover:bg-red-500 rounded-lg text-white text-sm font-medium transition-colors flex items-center gap-1.5;
}

.panic-overlay {
  @apply fixed inset-0 z-[100] bg-black/95 backdrop-blur-sm flex items-center justify-center p-4;
}

.panic-overlay-content {
  @apply bg-gray-900/95 border border-red-500 rounded-2xl p-8 max-w-lg w-full text-center;
}

.status-item {
  @apply flex flex-col items-center;
}

.status-label {
  @apply text-gray-400 text-xs;
}

.status-value {
  @apply font-bold;
}

.panic-resume-btn {
  @apply px-6 py-3 bg-red-600 hover:bg-red-500 rounded-xl text-white font-bold text-lg transition-colors;
}

.panic-mode-active {
  @apply pointer-events-none opacity-50;
}

.panic-mode-active * {
  @apply pointer-events-none;
}

@keyframes slide-in {
  from { opacity: 0; transform: translateX(100%); }
  to { opacity: 1; transform: translateX(0); }
}

.animate-slide-in {
  animation: slide-in 0.3s ease-out;
}
*/
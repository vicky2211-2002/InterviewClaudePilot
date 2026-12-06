import React, { useEffect, useState, useCallback } from 'react';
import { useScreenReader, useMultiMonitor } from '../hooks/useEnhancedFeatures';
import { 
  Monitor, 
  Search, 
  Eye, 
  Zap, 
  Clipboard, 
  RefreshCw, 
  ExternalLink,
  CheckCircle,
  AlertCircle,
  Loader2,
  Maximize2,
} from 'lucide-react';

export function ScreenReaderPanel() {
  const {
    isReading,
    lastResult,
    availableWindows,
    targetMonitor,
    targetApp,
    isOCRAvailable,
    isAccessibilityAvailable,
    readScreen,
    setMonitor,
    setApp,
    refreshWindows,
    autoDetectCodingWindow,
    setLastResult,
  } = useScreenReader();
  
  const { monitors, interviewMonitorId, codingMonitorId, interviewMonitor, codingMonitor, setInterviewMonitor, setCodingMonitor } = useMultiMonitor();
  
  const [showWindowPicker, setShowWindowPicker] = useState(false);
  const [showMonitorPicker, setShowMonitorPicker] = useState(false);
  const [readingHistory, setReadingHistory] = useState<any[]>([]);
  
  // Auto-detect coding window on mount
  useEffect(() => {
    autoDetectCodingWindow();
    refreshWindows();
  }, []);
  
  // Add to history when new result arrives
  useEffect(() => {
    if (lastResult) {
      setReadingHistory(prev => [lastResult, ...prev.slice(0, 9)]);
    }
  }, [lastResult]);
  
  const handleReadScreen = useCallback(async () => {
    try {
      const result = await readScreen({ 
        targetApp: targetApp || undefined,
        monitorId: targetMonitor || undefined,
      });
      return result;
    } catch (error) {
      console.error('Screen read failed:', error);
    }
  }, [readScreen, targetApp, targetMonitor]);
  
  const getSourceBadge = (source: string) => {
    switch (source) {
      case 'accessibility':
        return <span title="Accessibility Tree"><Zap className="w-3 h-3 text-green-400" /></span>;
      case 'ocr':
        return <span title="OCR"><Eye className="w-3 h-3 text-blue-400" /></span>;
      case 'clipboard':
        return <span title="Clipboard"><Clipboard className="w-3 h-3 text-amber-400" /></span>;
      default:
        return null;
    }
  };
  
  return (
    <div className="screen-reader-panel">
      {/* Header */}
      <div className="panel-header">
        <div className="header-left">
          <Zap className="w-5 h-5 text-green-400" />
          <h3 className="panel-title">Screen Reader</h3>
        </div>
        <div className="header-right">
          <button 
            onClick={handleReadScreen}
            disabled={isReading}
            className="read-btn"
          >
            {isReading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Reading...</span>
              </>
            ) : (
              <>
                <Eye className="w-4 h-4" />
                <span>Read Screen</span>
              </>
            )}
          </button>
        </div>
      </div>
      
      {/* Capabilities Status */}
      <div className="capabilities-bar">
        <div className={`capability ${isAccessibilityAvailable ? 'available' : 'unavailable'}`}>
          <Zap className="w-3 h-3" />
          <span>Accessibility</span>
          {isAccessibilityAvailable ? <CheckCircle className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
        </div>
        <div className={`capability ${isOCRAvailable ? 'available' : 'unavailable'}`}>
          <Eye className="w-3 h-3" />
          <span>OCR</span>
          {isOCRAvailable ? <CheckCircle className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
        </div>
      </div>
      
      {/* Target Selection */}
      <div className="target-selection">
        <div className="target-row">
          <label className="target-label">Monitor</label>
          <div className="target-value">
            {interviewMonitor ? (
              <>
                <Monitor className="w-3 h-3" />
                <span>{interviewMonitor.name}</span>
              </>
            ) : (
              <span className="text-gray-400">Auto</span>
            )}
            <button 
              onClick={() => setShowMonitorPicker(true)}
              className="picker-btn"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
        
        <div className="target-row">
          <label className="target-label">App</label>
          <div className="target-value">
            {targetApp ? (
              <>
                <Zap className="w-3 h-3" />
                <span>{targetApp}</span>
              </>
            ) : (
              <span className="text-gray-400">Auto-detect</span>
            )}
            <button 
              onClick={() => setShowWindowPicker(true)}
              className="picker-btn"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
        
        <button 
          onClick={autoDetectCodingWindow}
          className="auto-detect-btn"
          disabled={isReading}
        >
          <Zap className="w-4 h-4" />
          <span>Auto-detect Coding Window</span>
        </button>
      </div>
      
      {/* Monitor Picker Modal */}
      {showMonitorPicker && (
        <div className="modal-overlay" onClick={() => setShowMonitorPicker(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h4>Select Interview Monitor</h4>
              <button onClick={() => setShowMonitorPicker(false)} className="close-btn">×</button>
            </div>
            <div className="monitor-list">
              {monitors.map(m => (
                <button
                  key={m.id}
                  onClick={() => {
                    setInterviewMonitor(m.id);
                    setShowMonitorPicker(false);
                  }}
                  className={`monitor-item ${interviewMonitorId === m.id ? 'selected' : ''}`}
                >
                  <div className="monitor-info">
                    <Monitor className="w-4 h-4" />
                    <div>
                      <span className="monitor-name">{m.name}</span>
                      <span className="monitor-details">{m.bounds.width}×{m.bounds.height} @ {m.scaleFactor}x</span>
                    </div>
                  </div>
                  {m.isPrimary && <span className="primary-badge">Primary</span>}
                  {interviewMonitorId === m.id && <CheckCircle className="w-4 h-4 text-green-400" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      
      {/* Window Picker Modal */}
      {showWindowPicker && (
        <div className="modal-overlay" onClick={() => setShowWindowPicker(false)}>
          <div className="modal wide" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h4>Select Target Window</h4>
              <button onClick={() => setShowWindowPicker(false)} className="close-btn">×</button>
            </div>
            <div className="window-search">
              <Search className="w-4 h-4" />
              <input
                type="text"
                placeholder="Search windows..."
                className="search-input"
                onChange={(e) => {/* filter logic */}}
              />
            </div>
            <div className="window-list">
              {availableWindows.map(w => (
                <button
                  key={w.id}
                  onClick={() => {
                    setApp(w.appName);
                    setShowWindowPicker(false);
                  }}
                  className={`window-item ${targetApp === w.appName ? 'selected' : ''}`}
                >
                  <div className="window-icon">
                    {w.appName.toLowerCase().includes('code') && <Zap className="w-5 h-5" />}
                    {w.appName.toLowerCase().includes('chrome') && <ExternalLink className="w-5 h-5" />}
                    {w.appName.toLowerCase().includes('intellij') && <Maximize2 className="w-5 h-5" />}
                  </div>
                  <div className="window-info">
                    <span className="window-name">{w.name}</span>
                    <span className="window-app">{w.appName}</span>
                  </div>
                  {targetApp === w.appName && <CheckCircle className="w-4 h-4 text-green-400" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      
      {/* Last Result Display */}
      {lastResult && (
        <div className="result-display">
          <div className="result-header">
            <div className="result-meta">
              <span className="result-app">{lastResult.appName}</span>
              <span className="result-time">{new Date(lastResult.timestamp).toLocaleTimeString()}</span>
              {getSourceBadge(lastResult.source)}
            </div>
            <div className="result-actions">
              <button onClick={() => navigator.clipboard.writeText(lastResult.text)} className="action-btn">
                <Clipboard className="w-4 h-4" />
              </button>
              <button onClick={() => setLastResult(null)} className="action-btn">
                <CheckCircle className="w-4 h-4" />
              </button>
            </div>
          </div>
          <pre className="result-text">{lastResult.text}</pre>
        </div>
      )}
      
      {/* Reading History */}
      {readingHistory.length > 0 && !lastResult && (
        <div className="history-section">
          <h4 className="history-title">Recent Reads</h4>
          <div className="history-list">
            {readingHistory.slice(0, 5).map((item, i) => (
              <button
                key={i}
                onClick={() => setLastResult(item)}
                className="history-item"
              >
                <div className="history-preview">
                  <span className="history-app">{item.appName}</span>
                  <span className="history-time">{new Date(item.timestamp).toLocaleTimeString()}</span>
                  {getSourceBadge(item.source)}
                </div>
                <span className="history-text">{item.text.slice(0, 80)}...</span>
              </button>
            ))}
          </div>
        </div>
      )}
      
      {/* Auto-detect Hint */}
      {!targetApp && availableWindows.length > 0 && !isReading && (
        <div className="hint-banner">
          <Zap className="w-4 h-4" />
          <span>Click "Auto-detect Coding Window" to find LeetCode, VS Code, or other coding windows automatically.</span>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// CSS Styles
// ============================================================================

/*
.screen-reader-panel {
  @apply bg-gray-900/95 border border-gray-700 rounded-xl p-4 space-y-4;
}

.panel-header {
  @apply flex items-center justify-between;
}

.panel-title {
  @apply text-white font-bold text-lg;
}

.header-left {
  @apply flex items-center gap-2;
}

.header-right { @apply flex-1 flex justify-end; }

.read-btn {
  @apply flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-500 disabled:bg-green-600/50 rounded-lg text-white font-medium transition-colors;
}

.capabilities-bar {
  @apply flex gap-3;
}

.capability {
  @apply flex items-center gap-2 px-3 py-2 bg-gray-800 rounded-lg text-sm text-gray-300;
}

.capability.available { @apply border border-green-500/30; }
.capability.unavailable { @apply border border-red-500/30; }

.target-selection {
  @apply space-y-3;
}

.target-row {
  @apply flex items-center gap-3;
}

.target-label {
  @apply w-20 text-gray-400 text-sm font-medium;
}

.target-value {
  @apply flex-1 flex items-center gap-2 px-3 py-2 bg-gray-800 rounded-lg text-white text-sm;
}

.picker-btn {
  @apply p-1.5 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors;
}

.auto-detect-btn {
  @apply w-full flex items-center justify-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:bg-amber-600/50 rounded-lg text-white font-medium text-sm transition-colors;
}

.modal-overlay {
  @apply fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4;
}

.modal {
  @apply bg-gray-900 border border-gray-700 rounded-xl max-h-[80vh] overflow-hidden w-full max-w-md;
}

.modal.wide { @apply max-w-2xl; }

.modal-header {
  @apply flex items-center justify-between px-4 py-3 border-b border-gray-700;
}

.modal-header h4 { @apply text-white font-bold; }

.close-btn {
  @apply p-1 text-gray-400 hover:text-white rounded transition-colors;
}

.monitor-list, .window-list {
  @apply max-h-[60vh] overflow-y-auto;
}

.monitor-item, .window-item {
  @apply w-full px-4 py-3 text-left flex items-center gap-3 hover:bg-gray-800/50 transition-colors;
}

.monitor-item.selected, .window-item.selected {
  @apply bg-blue-500/10;
}

.monitor-info, .window-info {
  @apply flex-1 flex flex-col min-w-0;
}

.monitor-name, .window-name {
  @apply text-white font-medium truncate block;
}

.monitor-details, .window-app {
  @apply text-gray-400 text-xs truncate block;
}

.primary-badge {
  @apply px-2 py-0.5 bg-blue-500/20 text-blue-400 text-xs rounded;
}

.result-display {
  @apply bg-gray-950 border border-gray-700 rounded-lg p-4 space-y-2;
}

.result-header {
  @apply flex items-center justify-between mb-2;
}

.result-meta {
  @apply flex items-center gap-2 flex-wrap;
}

.result-app {
  @apply px-2 py-0.5 bg-blue-500/20 text-blue-400 text-xs rounded;
}

.result-time {
  @apply text-gray-400 text-xs;
}

.result-actions {
  @apply flex gap-2;
}

.action-btn {
  @apply p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors;
}

.result-text {
  @apply text-white text-sm whitespace-pre-wrap font-mono bg-gray-950 p-3 rounded max-h-64 overflow-y-auto;
}

.history-section {
  @apply space-y-2;
}

.history-title {
  @apply text-white font-bold text-sm;
}

.history-list {
  @apply space-y-1;
}

.history-item {
  @apply w-full px-3 py-2 bg-gray-800 rounded-lg text-left hover:bg-gray-700/50 transition-colors;
}

.history-preview {
  @apply flex items-center gap-2 mb-1;
}

.history-app {
  @apply px-1.5 py-0.5 bg-gray-700 text-xs text-gray-300 rounded;
}

.history-time {
  @apply text-gray-500 text-xs;
}

.history-text {
  @apply text-gray-300 text-sm truncate block;
}

.hint-banner {
  @apply flex items-center gap-2 p-3 bg-amber-900/30 border border-amber-500/30 rounded-lg text-amber-300 text-sm;
}

.search-input {
  @apply flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm focus:border-blue-500 focus:outline-none;
}
*/
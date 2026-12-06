import React, { useEffect, useState, useCallback } from 'react';
import { useCoachConsole } from '../hooks/useEnhancedFeatures';
import { 
  Wifi, WifiOff, QrCode, Users, MessageSquare, 
  Lightbulb, Send, Copy, Shield, AlertTriangle,
  Link, X, Settings, Zap, Loader2, CheckCircle,
} from 'lucide-react';

export function CoachConsole() {
  const {
    state,
    startConsole,
    stopConsole,
    sendHint,
    sendChat,
  } = useCoachConsole();
  
  const [hintText, setHintText] = useState('');
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [showQR, setShowQR] = useState(true);
  const [activeTab, setActiveTab] = useState<'hints' | 'chat' | 'coaches'>('hints');
  
  const copyURL = useCallback(async () => {
    if (state.url) {
      await navigator.clipboard.writeText(state.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [state.url]);
  
  const handleSendHint = useCallback(() => {
    if (hintText.trim()) {
      sendHint(hintText.trim());
      setHintText('');
    }
  }, [hintText, sendHint]);
  
  const handleSendChat = useCallback(() => {
    if (chatText.trim()) {
      sendChat(chatText.trim());
      setChatText('');
    }
  }, [chatText, sendChat]);
  
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (activeTab === 'hints') handleSendHint();
      else if (activeTab === 'chat') handleSendChat();
    }
  };
  
  return (
    <div className="coach-console">
      {/* Header */}
      <div className="console-header">
        <div className="header-left">
          <Zap className="w-5 h-5 text-amber-500" />
          <h3 className="console-title">Coach Console</h3>
        </div>
        <div className="header-status">
          <span className={`status-indicator ${state.isActive ? 'active' : 'inactive'}`} />
          <span className="status-text">
            {state.isActive ? 'Live' : 'Offline'}
          </span>
        </div>
        <div className="header-actions">
          {!state.isActive ? (
            <button onClick={startConsole} className="start-btn">
              <Wifi className="w-4 h-4" />
              <span>Start Console</span>
            </button>
          ) : (
            <button onClick={stopConsole} className="stop-btn">
              <WifiOff className="w-4 h-4" />
              <span>Stop</span>
            </button>
          )}
        </div>
      </div>
      
      {/* Connection Info */}
      {state.isActive && (
        <div className="connection-info">
          <div className="info-row">
            <Label>Console URL</Label>
            <div className="url-row">
              <input 
                type="text" 
                value={state.url || ''} 
                readOnly 
                className="url-input"
              />
              <button onClick={copyURL} className="copy-btn" title={copied ? 'Copied!' : 'Copy URL'}>
                {copied ? <CheckCircle className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>
          
          <div className="info-row">
            <Label>PIN</Label>
            <div className="pin-display">
              <span className="pin-code">{state.pin || '----'}</span>
              <button className="copy-btn" onClick={() => navigator.clipboard.writeText(state.pin || '')} title="Copy PIN">
                <Copy className="w-4 h-4" />
              </button>
            </div>
          </div>
          
          {state.qrCode && showQR && (
            <div className="qr-section">
              <Label>QR Code</Label>
              <div className="qr-code">
                <img src={state.qrCode} alt="Coach Console QR Code" />
              </div>
              <button onClick={() => setShowQR(false)} className="toggle-qr">
                Hide QR
              </button>
            </div>
          )}
          
          {!showQR && state.qrCode && (
            <button onClick={() => setShowQR(true)} className="show-qr-btn">
              <QrCode className="w-4 h-4" />
              <span>Show QR Code</span>
            </button>
          )}
        </div>
      )}
      
      {/* Firewall Helper */}
      {state.isActive && (
        <div className="firewall-helper">
          <AlertTriangle className="w-4 h-4 text-amber-400" />
          <span>Coach can't connect? </span>
          <button onClick={() => window.electronAPI?.allowBridgeFirewall?.()} className="firewall-btn">
            <Shield className="w-4 h-4" />
            <span>Allow through Firewall</span>
          </button>
        </div>
      )}
      
      {/* Tabs */}
      <div className="console-tabs">
        <button 
          className={`tab ${activeTab === 'hints' ? 'active' : ''}`}
          onClick={() => setActiveTab('hints')}
        >
          <Lightbulb className="w-4 h-4" />
          <span>Hints</span>
          {state.hints.length > 0 && <span className="badge">{state.hints.length}</span>}
        </button>
        <button 
          className={`tab ${activeTab === 'chat' ? 'active' : ''}`}
          onClick={() => setActiveTab('chat')}
        >
          <MessageSquare className="w-4 h-4" />
          <span>Chat</span>
          {state.chat.length > 0 && <span className="badge">{state.chat.length}</span>}
        </button>
        <button 
          className={`tab ${activeTab === 'coaches' ? 'active' : ''}`}
          onClick={() => setActiveTab('coaches')}
        >
          <Users className="w-4 h-4" />
          <span>Coaches</span>
          {state.coaches.length > 0 && <span className="badge">{state.coaches.length}</span>}
        </button>
      </div>
      
      {/* Tab Content */}
      <div className="tab-content">
        {/* Hints Tab */}
        {activeTab === 'hints' && (
          <div className="hints-panel">
            {state.hints.length === 0 ? (
              <div className="empty-state">
                <Lightbulb className="w-12 h-12 text-gray-600" />
                <p>No hints yet. Coaches can send hints from their console.</p>
              </div>
            ) : (
              <div className="hints-list">
                {state.hints.slice().reverse().map((hint, i) => (
                  <div key={i} className="hint-item">
                    <div className="hint-header">
                      <span className="hint-by">{hint.by}</span>
                      <span className="hint-time">{new Date(hint.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div className="hint-text">{hint.text}</div>
                    <div className="hint-actions">
                      <button className="hint-action-btn" onClick={() => navigator.clipboard.writeText(hint.text)}>
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            
            {/* Send Hint Form */}
            <div className="send-form">
              <textarea
                value={hintText}
                onChange={e => setHintText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type a hint... (Enter to send)"
                className="hint-input"
                rows={2}
              />
              <div className="send-form-footer">
                <span className="hint-hint">Enter to send • Shift+Enter for new line</span>
                <button 
                  onClick={handleSendHint}
                  disabled={!hintText.trim()}
                  className="send-btn"
                >
                  <Send className="w-4 h-4" />
                  <span>Send Hint</span>
                </button>
              </div>
            </div>
          </div>
        )}
        
        {/* Chat Tab */}
        {activeTab === 'chat' && (
          <div className="chat-panel">
            {state.chat.length === 0 ? (
              <div className="empty-state">
                <MessageSquare className="w-12 h-12 text-gray-600" />
                <p>No chat messages yet.</p>
              </div>
            ) : (
              <div className="chat-messages">
                {state.chat.map((msg, i) => (
                  <div key={i} className="chat-message">
                    <div className="chat-header">
                      <span className="chat-by">{msg.by}</span>
                      <span className="chat-time">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div className="chat-text">{msg.text}</div>
                  </div>
                ))}
              </div>
            )}
            
            <div className="send-form">
              <textarea
                value={chatText}
                onChange={e => setChatText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Chat with coaches... (Enter to send)"
                className="chat-input"
                rows={2}
              />
              <button 
                onClick={handleSendChat}
                disabled={!chatText.trim()}
                className="send-btn"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </div>
          </div>
        )}
        
        {/* Coaches Tab */}
        {activeTab === 'coaches' && (
          <div className="coaches-panel">
            {state.coaches.length === 0 ? (
              <div className="empty-state">
                <Users className="w-12 h-12 text-gray-600" />
                <p>No coaches connected yet.</p>
                <p className="text-sm">Share the QR code or URL with your coach.</p>
              </div>
            ) : (
              <div className="coaches-list">
                {state.coaches.map((coach, i) => (
                  <div key={i} className="coach-item">
                    <div className="coach-avatar">
                      <span>{coach.name?.charAt(0).toUpperCase() || 'C'}</span>
                    </div>
                    <div className="coach-info">
                      <span className="coach-name">{coach.name || `Coach ${i + 1}`}</span>
                      <span className="coach-status">Connected {formatDuration(Date.now() - coach.connectedAt)}</span>
                    </div>
                    <div className="coach-status online" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Helper components
const Label = ({ children }: { children: React.ReactNode }) => (
  <label className="form-label">{children}</label>
);

const formatDuration = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
};

// ============================================================================
// CSS Styles
// ============================================================================

/*
.coach-console {
  @apply bg-gray-900/95 border border-gray-700 rounded-xl p-4 space-y-4;
}

.console-header {
  @apply flex items-center justify-between;
}

.header-left {
  @apply flex items-center gap-2;
}

.console-title {
  @apply text-white font-bold text-lg;
}

.header-status {
  @apply flex items-center gap-2;
}

.status-indicator {
  @apply w-2 h-2 rounded-full;
}

.status-indicator.active {
  @apply bg-green-400 animate-pulse;
}

.status-indicator.inactive {
  @apply bg-gray-500;
}

.status-text {
  @apply text-sm text-gray-300;
}

.header-actions { @apply flex-1 flex justify-end; }

.start-btn {
  @apply flex items-center gap-2 px-3 py-1.5 bg-green-600 hover:bg-green-500 rounded-lg text-white text-sm font-medium;
}

.stop-btn {
  @apply flex items-center gap-2 px-3 py-1.5 bg-red-600 hover:bg-red-500 rounded-lg text-white text-sm font-medium;
}

.connection-info {
  @apply space-y-3 border-t border-gray-700 pt-4;
}

.info-row {
  @apply space-y-1;
}

.form-label {
  @apply text-xs text-gray-400 font-medium;
}

.url-row {
  @apply flex gap-2;
}

.url-input {
  @apply flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm font-mono;
}

.copy-btn {
  @apply p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors;
}

.pin-display {
  @apply flex items-center gap-2;
}

.pin-code {
  @apply flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-lg font-mono letter-wider;
}

.qr-section {
  @apply space-y-2;
}

.qr-code {
  @apply flex justify-center;
}

.qr-code img {
  @apply w-40 h-40 bg-white p-2 rounded;
}

.toggle-qr {
  @apply text-sm text-gray-400 hover:text-white transition-colors;
}

.show-qr-btn {
  @apply flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors;
}

.firewall-helper {
  @apply flex items-center gap-2 p-3 bg-amber-900/30 border border-amber-500/30 rounded-lg text-amber-300 text-sm;
}

.firewall-btn {
  @apply flex items-center gap-2 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 rounded-lg text-white text-sm font-medium;
}

.console-tabs {
  @apply flex border-b border-gray-700 mb-4;
}

.tab {
  @apply flex items-center gap-2 px-4 py-2 text-gray-400 hover:text-white hover:bg-gray-800/50 rounded-t-lg transition-colors border-b-2 border-transparent;
}

.tab.active {
  @apply text-white border-blue-500 bg-gray-800/50;
}

.badge {
  @apply ml-2 px-1.5 py-0.5 bg-blue-500/20 text-blue-400 text-xs rounded-full;
}

.tab-content {
  @apply min-h-[200px];
}

.hints-panel, .chat-panel, .coaches-panel {
  @apply space-y-4;
}

.empty-state {
  @apply flex flex-col items-center justify-center py-12 text-center text-gray-500;
}

.empty-state p {
  @apply mt-2 text-gray-400;
}

.empty-state .text-sm {
  @apply text-gray-500;
}

.hints-list, .chat-messages {
  @apply space-y-2 max-h-[300px] overflow-y-auto pr-2;
}

.hint-item, .chat-message {
  @apply bg-gray-800/50 border border-gray-700 rounded-lg p-3;
}

.hint-header, .chat-header {
  @apply flex items-center justify-between mb-1 text-xs;
}

.hint-by, .chat-by {
  @apply font-medium text-gray-300;
}

.hint-time, .chat-time {
  @apply text-gray-500;
}

.hint-text, .chat-text {
  @apply text-white text-sm whitespace-pre-wrap;
}

.hint-actions {
  @apply mt-2 flex justify-end;
}

.hint-action-btn {
  @apply p-1 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors;
}

.send-form {
  @apply border-t border-gray-700 pt-4;
}

.hint-input, .chat-input {
  @apply w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm resize-none focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500;
}

.send-form-footer {
  @apply flex items-center justify-between mt-2;
}

.hint-hint {
  @apply text-xs text-gray-500;
}

.send-btn {
  @apply flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/50 rounded-lg text-white font-medium transition-colors;
}

.coaches-list {
  @apply space-y-2;
}

.coach-item {
  @apply flex items-center gap-3 p-3 bg-gray-800/50 border border-gray-700 rounded-lg;
}

.coach-avatar {
  @apply w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400 font-bold;
}

.coach-info {
  @apply flex-1 flex flex-col;
}

.coach-name {
  @apply text-white font-medium;
}

.coach-status {
  @apply text-gray-400 text-xs;
}

.coach-status.online {
  @apply w-2 h-2 rounded-full bg-green-400 ml-auto;
}

.form-label {
  @apply block text-xs text-gray-400 font-medium mb-1;
}
*/
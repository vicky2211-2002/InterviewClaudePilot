import React, { useEffect, useState, useCallback } from 'react';
import { useSessionRecording } from '../hooks/useEnhancedFeatures';
import { 
  Circle, Square, Clock, Download, Play, Pause, 
  Trash2, FileText, Lock, Unlock, Eye, EyeOff,
  Loader2, CheckCircle, AlertCircle, Mic, MicOff,
  Copy, Play as PlayIcon
} from 'lucide-react';

// Helper components
const Label = ({ children }: { children: React.ReactNode }) => (
  <label className="form-label">{children}</label>
);

export function SessionRecorder() {
  const {
    isRecording,
    currentSession,
    sessions,
    startRecording,
    stopRecording,
    replaySession,
  } = useSessionRecording();
  
  const [showReplayModal, setShowReplayModal] = useState(false);
  const [replaySessionId, setReplaySessionId] = useState<string | null>(null);
  const [replayPassphrase, setReplayPassphrase] = useState('');
  const [replayEvents, setReplayEvents] = useState<any[]>([]);
  const [replayProgress, setReplayProgress] = useState(0);
  const [isReplaying, setIsReplaying] = useState(false);
  
  const handleStartRecording = useCallback(async () => {
    const session = await startRecording();
    if (session) {
      // Recording started successfully
    }
  }, [startRecording]);
  
  const handleStopRecording = useCallback(async () => {
    const session = await stopRecording();
    if (session) {
      // Recording stopped, added to sessions list
    }
  }, [stopRecording]);
  
  const handleReplay = useCallback(async (sessionId: string) => {
    setReplaySessionId(sessionId);
    setReplayPassphrase('');
    setReplayEvents([]);
    setReplayProgress(0);
    setShowReplayModal(true);
  }, []);
  
  const handleReplaySubmit = useCallback(async () => {
    if (!replaySessionId || !replayPassphrase) return;
    
    setIsReplaying(true);
    setReplayProgress(0);
    setReplayEvents([]);
    
    try {
      // In real implementation, this would call the main process
      // const events = await electronAPI.ipcRenderer.invoke('replay-session', {
      //   sessionId: replaySessionId,
      //   passphrase: replayPassphrase
      // });
      // setReplayEvents(events);
      
      // Mock for now
      setReplayEvents([
        { type: 'audio', timestamp: 0, data: 'Session started' },
        { type: 'transcript', timestamp: 5000, speaker: 'interviewer', text: 'Tell me about yourself.' },
        { type: 'answer', timestamp: 10000, text: 'I am a frontend developer...' },
      ]);
      setReplayProgress(100);
    } catch (error) {
      console.error('Replay failed:', error);
    } finally {
      setIsReplaying(false);
    }
  }, [replaySessionId, replayPassphrase]);
  
  const handleDeleteSession = useCallback(async (sessionId: string) => {
    if (window.confirm('Delete this session recording? This cannot be undone.')) {
      // Would call electronAPI.ipcRenderer.invoke('delete-session', sessionId)
      console.log('Delete session:', sessionId);
    }
  }, []);
  
  const formatDuration = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    return `${minutes}m ${seconds % 60}s`;
  };
  
  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleString();
  };
  
  return (
    <div className="session-recorder">
      {/* Header */}
      <div className="recorder-header">
        <div className="header-left">
          <Circle className="w-5 h-5 text-red-500" />
          <h3 className="recorder-title">Session Recorder</h3>
        </div>
        <div className="header-status">
          {isRecording && (
            <span className="recording-badge">
              <Circle className="w-4 h-4 animate-pulse" />
              <span>REC</span>
              <span className="recording-time">{formatDuration(Date.now() - (currentSession?.startedAt || Date.now()))}</span>
            </span>
          )}
        </div>
      </div>
      
      {/* Current Session Controls */}
      {currentSession && (
        <div className="current-session">
          <div className="session-info">
            <div className="info-row">
              <Label>Candidate</Label>
              <span>{currentSession.candidateName || 'Not set'}</span>
            </div>
            <div className="info-row">
              <Label>Company</Label>
              <span>{currentSession.companyName || 'Not set'}</span>
            </div>
            <div className="info-row">
              <Label>Duration</Label>
              <span>{formatDuration(Date.now() - currentSession.startedAt)}</span>
            </div>
            <div className="info-row">
              <Label>Started</Label>
              <span>{formatTime(currentSession.startedAt)}</span>
            </div>
          </div>
          <button 
            onClick={handleStopRecording}
            className="stop-recording-btn"
          >
            <Square className="w-4 h-4" />
            <span>Stop Recording</span>
          </button>
        </div>
      )}
      
      {!currentSession && !isRecording && (
        <button onClick={handleStartRecording} className="start-recording-btn">
          <Circle className="w-5 h-5" />
          <span>Start New Recording</span>
        </button>
      )}
      
      {/* Sessions List */}
      <div className="sessions-section">
        <div className="section-header">
          <h4 className="section-title">Recorded Sessions</h4>
          <span className="session-count">{sessions.length} sessions</span>
        </div>
        
        {sessions.length === 0 ? (
          <div className="empty-state">
            <Circle className="w-12 h-12 text-gray-600" />
            <p>No recordings yet</p>
            <p className="text-sm">Start a recording to capture your interview session</p>
          </div>
        ) : (
          <div className="sessions-list">
            {sessions.map(session => (
              <div key={session.id} className="session-item">
                <div className="session-main">
                  <div className="session-header">
                    <div className="session-title-row">
                      <span className="session-candidate">{session.candidateName || 'Unknown'}</span>
                      <span className="session-company">{session.companyName}</span>
                    </div>
                    <div className="session-meta">
                      <span className="session-time">{formatTime(session.startedAt)}</span>
                      <span className="session-duration">{formatDuration((session.endedAt || Date.now()) - session.startedAt)}</span>
                      {session.endedAt && <span className="status ended">Ended</span>}
                    </div>
                  </div>
                  <div className="session-details">
                    <span className="session-id">{session.id.slice(0, 12)}...</span>
                  </div>
                  <div className="session-actions">
                    {session.endedAt && (
                      <button 
                        onClick={() => handleReplay(session.id)}
                        className="action-btn replay-btn"
                        title="Replay Session"
                      >
                        <PlayIcon className="w-4 h-4" />
                        <span>Replay</span>
                      </button>
                    )}
                    <button 
                      onClick={() => handleDeleteSession(session.id)}
                      className="action-btn delete-btn"
                      title="Delete Session"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => navigator.clipboard.writeText(session.id)}
                      className="action-btn copy-btn"
                      title="Copy Session ID"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
          </div>
        }
      </div>
      
      {/* Replay Modal */}
      {showReplayModal && (
        <div className="modal-overlay" onClick={() => setShowReplayModal(false)}>
          <div className="modal large" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h4>Replay Session</h4>
              <button onClick={() => { setShowReplayModal(false); setReplaySessionId(null); }} className="close-btn">×</button>
            </div>
            
            {!replayEvents.length && !isReplaying && (
              <div className="modal-body">
                <Label>Enter Passphrase to Decrypt</Label>
                <input
                  type="password"
                  value={replayPassphrase}
                  onChange={e => setReplayPassphrase(e.target.value)}
                  placeholder="Enter session passphrase"
                  className="replay-passphrase"
                  autoFocus
                />
                <div className="replay-actions">
                  <button onClick={() => { setShowReplayModal(false); setReplaySessionId(null); }} className="btn-secondary">
                    Cancel
                  </button>
                  <button onClick={handleReplaySubmit} disabled={!replayPassphrase || isReplaying} className="btn-primary">
                    {isReplaying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                    <span>{isReplaying ? 'Decrypting...' : 'Decrypt & Replay'}</span>
                  </button>
                </div>
              </div>
            )}
            
            {isReplaying && (
              <div className="modal-body">
                <div className="replay-progress">
                  <div className="progress-bar">
                    <div className="progress-fill" style={{ width: `${replayProgress}%` }} />
                  </div>
                  <span className="progress-text">Decrypting... {replayProgress}%</span>
                </div>
              </div>
            )}
            
            {replayEvents.length > 0 && (
              <div className="modal-body replay-events">
                <div className="replay-header">
                  <h4>Session Replay</h4>
                  <button onClick={() => { setShowReplayModal(false); setReplayEvents([]); }} className="close-btn">×</button>
                </div>
                <div className="events-timeline">
                  {replayEvents.map((event, i) => (
                    <div key={i} className={`event-item ${event.type}`}>
                      <div className="event-time">{formatTime(event.timestamp)}</div>
                      <div className="event-content">
                        <span className="event-type">{event.type}</span>
                        {event.speaker && <span className="event-speaker">{event.speaker}</span>}
                        <span className="event-text">{event.text || event.data}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default SessionRecorder;
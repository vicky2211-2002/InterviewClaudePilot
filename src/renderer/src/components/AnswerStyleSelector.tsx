import React, { useState, useEffect } from 'react';
import { useAnswerStyleProfiles } from '../hooks/useEnhancedFeatures';
import { ChevronDown, ChevronUp, Plus, Settings, Pen, Trash2, Copy, Check } from 'lucide-react';

export function AnswerStyleSelector() {
  const {
    profiles,
    builtInProfiles,
    customProfiles,
    selectedProfile,
    selectedProfileId,
    selectProfile,
    cycleProfile,
    addCustomProfile,
    updateProfile,
    deleteProfile,
  } = useAnswerStyleProfiles();
  
  const [isOpen, setIsOpen] = useState(false);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [editingProfile, setEditingProfile] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    systemPromptTemplate: '',
    maxTokens: 800,
    temperature: 0.3,
    structureHints: '',
    verbosity: 'balanced' as 'terse' | 'balanced' | 'verbose',
  });
  
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingProfile) {
      updateProfile(editingProfile, {
        name: formData.name,
        systemPromptTemplate: formData.systemPromptTemplate,
        maxTokens: formData.maxTokens,
        temperature: formData.temperature,
        structureHints: formData.structureHints.split(',').map(s => s.trim()).filter(Boolean),
        verbosity: formData.verbosity,
      });
      setEditingProfile(null);
    } else {
      addCustomProfile({
        name: formData.name,
        systemPromptTemplate: formData.systemPromptTemplate,
        maxTokens: formData.maxTokens,
        temperature: formData.temperature,
        structureHints: formData.structureHints.split(',').map(s => s.trim()).filter(Boolean),
        verbosity: formData.verbosity,
      });
    }
    setFormData({
      name: '',
      systemPromptTemplate: '',
      maxTokens: 800,
      temperature: 0.3,
      structureHints: '',
      verbosity: 'balanced',
    });
    setShowCustomForm(false);
  };
  
  const startEdit = (profile: any) => {
    setEditingProfile(profile.id);
    setFormData({
      name: profile.name,
      systemPromptTemplate: profile.systemPromptTemplate,
      maxTokens: profile.maxTokens,
      temperature: profile.temperature,
      structureHints: profile.structureHints.join(', '),
      verbosity: profile.verbosity,
    });
    setShowCustomForm(true);
  };
  
  const handleDelete = (profileId: string) => {
    if (window.confirm('Delete this profile?')) {
      deleteProfile(profileId);
    }
  };
  
  const duplicateProfile = (profile: any) => {
    addCustomProfile({
      ...profile,
      name: `${profile.name} (Copy)`,
      id: undefined,
    });
  };
  
  return (
    <div className="answer-style-selector">
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="style-selector-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="style-icon">{selectedProfile.verbosity === 'terse' ? '⚡' : selectedProfile.verbosity === 'verbose' ? '📝' : '📋'}</span>
        <span className="style-name">{selectedProfile.name}</span>
        <span className="verbosity-badge verbosity-{selectedProfile.verbosity}">
          {selectedProfile.verbosity.charAt(0).toUpperCase() + selectedProfile.verbosity.slice(1)}
        </span>
        <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      
      {/* Dropdown */}
      {isOpen && (
        <div className="style-dropdown">
          {/* Built-in Profiles */}
          <div className="style-section">
            <h4 className="section-title">Built-in Profiles</h4>
            {builtInProfiles.map(profile => (
              <button
                key={profile.id}
                onClick={() => selectProfile(profile.id)}
                className={`style-option ${selectedProfileId === profile.id ? 'selected' : ''}`}
              >
                <div className="option-content">
                  <span className="option-icon">{profile.verbosity === 'terse' ? '⚡' : profile.verbosity === 'verbose' ? '📝' : '📋'}</span>
                  <div className="option-info">
                    <span className="option-name">{profile.name}</span>
                    <span className="option-hints">{profile.structureHints.join(' • ')}</span>
                  </div>
                  <span className={`verbosity-badge verbosity-${profile.verbosity} ${selectedProfileId === profile.id ? 'active' : ''}`}>
                    {profile.verbosity}
                  </span>
                  {selectedProfileId === profile.id && <Check className="w-4 h-4 text-green-500" />}
                </div>
              </button>
            ))}
          </div>
          
          {/* Custom Profiles */}
          {customProfiles.length > 0 && (
            <div className="style-section">
              <h4 className="section-title">Custom Profiles</h4>
              {customProfiles.map(profile => (
                <button
                  key={profile.id}
                  onClick={() => selectProfile(profile.id)}
                  className={`style-option ${selectedProfileId === profile.id ? 'selected' : ''} custom`}
                >
                  <div className="option-content">
                    <span className="option-icon">{profile.verbosity === 'terse' ? '⚡' : profile.verbosity === 'verbose' ? '📝' : '📋'}</span>
                    <div className="option-info">
                      <span className="option-name">{profile.name}</span>
                      <span className="option-hints">{profile.structureHints.join(' • ')}</span>
                    </div>
                    <span className={`verbosity-badge verbosity-${profile.verbosity} ${selectedProfileId === profile.id ? 'active' : ''}`}>
                      {profile.verbosity}
                    </span>
                    {selectedProfileId === profile.id && <Check className="w-4 h-4 text-green-500" />}
                    <div className="option-actions">
                      <button onClick={(e) => { e.stopPropagation(); startEdit(profile); }} className="action-btn" title="Edit">
                        <Pen className="w-4 h-4" />
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); duplicateProfile(profile); }} className="action-btn" title="Duplicate">
                        <Copy className="w-4 h-4" />
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); handleDelete(profile.id); }} className="action-btn danger" title="Delete">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
          
          {/* Add Custom Profile */}
          <div className="style-section">
            <button
              onClick={() => {
                setEditingProfile(null);
                setFormData({
                  name: '',
                  systemPromptTemplate: '',
                  maxTokens: 800,
                  temperature: 0.3,
                  structureHints: '',
                  verbosity: 'balanced',
                });
                setShowCustomForm(true);
              }}
              className="add-profile-btn"
            >
              <Plus className="w-4 h-4" />
              <span>Create Custom Profile</span>
            </button>
          </div>
          
          {/* Custom Profile Form */}
          {showCustomForm && (
            <form onSubmit={handleSubmit} className="custom-form">
              <h4>{editingProfile ? 'Edit Profile' : 'Create Custom Profile'}</h4>
              <div className="form-group">
                <label>Profile Name</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g., My Startup Style"
                  required
                />
              </div>
              <div className="form-group">
                <label>System Prompt Template</label>
                <textarea
                  value={formData.systemPromptTemplate}
                  onChange={e => setFormData({ ...formData, systemPromptTemplate: e.target.value })}
                  placeholder="You are a... (instructions for the AI)"
                  rows={3}
                  required
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Max Tokens</label>
                  <input
                    type="number"
                    value={formData.maxTokens}
                    onChange={e => setFormData({ ...formData, maxTokens: parseInt(e.target.value) })}
                    min={100}
                    max={4000}
                  />
                </div>
                <div className="form-group">
                  <label>Temperature</label>
                  <input
                    type="number"
                    step="0.1"
                    value={formData.temperature}
                    onChange={e => setFormData({ ...formData, temperature: parseFloat(e.target.value) })}
                    min={0}
                    max={2}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Structure Hints (comma separated)</label>
                <input
                  type="text"
                  value={formData.structureHints}
                  onChange={e => setFormData({ ...formData, structureHints: e.target.value })}
                  placeholder="STAR, Metrics, Trade-offs"
                />
              </div>
              <div className="form-group">
                <label>Verbosity</label>
                <select
                  value={formData.verbosity}
                  onChange={e => setFormData({ ...formData, verbosity: e.target.value as any })}
                >
                  <option value="terse">Terse (Concise)</option>
                  <option value="balanced">Balanced</option>
                  <option value="verbose">Verbose (Detailed)</option>
                </select>
              </div>
              <div className="form-actions">
                <button type="button" onClick={() => { setShowCustomForm(false); setEditingProfile(null); }} className="btn-secondary">
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  {editingProfile ? 'Save Changes' : 'Create Profile'}
                </button>
              </div>
            </form>
          )}
          
          {/* Quick Actions */}
          <div className="style-divider" />
          <div className="quick-actions">
            <button onClick={() => cycleProfile('prev')} className="quick-btn">
              <ChevronUp className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <button onClick={() => cycleProfile('next')} className="quick-btn">
              <span>Next</span>
              <ChevronDown className="w-4 h-4" />
            </button>
            <button onClick={() => { setShowCustomForm(true); setEditingProfile(null); }} className="quick-btn">
              <Settings className="w-4 h-4" />
              <span>Manage</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// CSS Styles (to be added to global CSS)
// ============================================================================

/*
.answer-style-selector {
  @apply relative;
}

.style-selector-trigger {
  @apply flex items-center gap-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm font-medium hover:bg-gray-700 transition-colors;
}

.style-icon {
  @apply text-lg;
}

.style-name {
  @apply font-medium truncate max-w-[150px];
}

.verbosity-badge {
  @apply px-2 py-0.5 rounded text-xs font-bold uppercase;
}

.verbosity-terse { @apply bg-amber-500/20 text-amber-400; }
.verbosity-balanced { @apply bg-blue-500/20 text-blue-400; }
.verbosity-verbose { @apply bg-purple-500/20 text-purple-400; }

.verbosity-badge.active { @apply ring-2 ring-green-500; }

.style-dropdown {
  @apply absolute bottom-full left-0 right-0 mb-2 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl overflow-hidden max-h-[500px] overflow-y-auto z-50;
}

.style-section {
  @apply border-b border-gray-800;
}

.style-section:last-child { @apply border-b-0; }

.section-title {
  @apply px-4 py-2 text-xs font-bold uppercase text-gray-400 tracking-wider bg-gray-800/50;
}

.style-option {
  @apply w-full px-4 py-3 text-left flex items-center gap-3 hover:bg-gray-800/50 transition-colors;
}

.style-option.selected { @apply bg-blue-500/10; }
.style-option.custom { @apply border-t border-gray-800; }

.option-content {
  @apply flex-1 flex items-center gap-3 min-w-0;
}

.option-icon { @apply text-lg flex-shrink-0; }

.option-info { @apply flex-1 min-w-0 flex flex-col; }

.option-name { @apply text-white font-medium truncate block; }

.option-hints { @apply text-gray-400 text-xs truncate block; }

.verbosity-badge { @apply px-2 py-0.5 rounded text-xs font-bold uppercase flex-shrink-0; }

.option-actions { @apply flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity; }

.action-btn {
  @apply p-1.5 rounded text-gray-400 hover:text-white hover:bg-gray-700 transition-colors;
}

.action-btn.danger:hover { @apply text-red-400 bg-red-900/20; }

.custom-form {
  @apply p-4 space-y-4 border-t border-gray-800 bg-gray-950;
}

.custom-form h4 { @apply text-white font-bold mb-2; }

.form-group { @apply space-y-1; }

.form-group label { @apply text-xs text-gray-400 block; }

.form-group input, .form-group textarea, .form-group select {
  @apply w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500;
}

.form-row { @apply grid grid-cols-2 gap-4; }

.form-actions { @apply flex gap-2 pt-2; }

.btn-primary { @apply flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-white font-medium; }
.btn-secondary { @apply px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg text-white font-medium; }

.style-divider { @apply border-t border-gray-800 my-2; }

.quick-actions { @apply grid grid-cols-3 gap-2 p-4; }

.quick-btn {
  @apply flex items-center justify-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white text-sm font-medium transition-colors;
}

@media (max-width: 400px) {
  .style-name { @apply hidden; }
  .quick-btn span { @apply hidden; }
}
*/
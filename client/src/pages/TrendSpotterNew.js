import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Sparkles, Plus, X, Loader2, Video, TrendingUp, FileText, CheckCircle, AlertCircle, BookOpen, ClipboardList, Users, MessageSquare, Edit, Trash2, Share2 } from 'lucide-react';
import toast from 'react-hot-toast';

const TrendSpotterNew = () => {
  const { getAccountId } = useAuth();
  const [view, setView] = useState('library'); // 'library', 'trends', 'board'
  const [libraryVideos, setLibraryVideos] = useState([]);
  const [selectedVideos, setSelectedVideos] = useState(new Set());
  const [trends, setTrends] = useState([]);
  const [briefs, setBriefs] = useState([]);
  const [selectedBrief, setSelectedBrief] = useState(null);
  const [showBriefModal, setShowBriefModal] = useState(false);
  const [showManualAddModal, setShowManualAddModal] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [manualLinks, setManualLinks] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const userId = getAccountId();

  useEffect(() => {
    if (userId) {
      loadLibrary();
      loadTrends();
      loadBriefs();
    }
  }, [userId, view]);

  const loadLibrary = async () => {
    if (!userId) return;
    try {
      const response = await fetch(`/api/trend-spotter/library?userId=${encodeURIComponent(userId)}`);
      const result = await response.json();
      if (result.success) {
        setLibraryVideos(result.videos);
      }
    } catch (error) {
      console.error('Error loading library:', error);
    }
  };

  const loadTrends = async () => {
    try {
      const response = await fetch(`/api/trend-spotter/templates?userId=${encodeURIComponent(userId || '')}`);
      const result = await response.json();
      if (result.success) {
        setTrends(result.templates);
      }
    } catch (error) {
      console.error('Error loading trends:', error);
    }
  };

  const loadBriefs = async () => {
    if (!userId) return;
    try {
      const response = await fetch(`/api/trend-spotter/content-board/briefs?userId=${encodeURIComponent(userId)}`);
      const result = await response.json();
      if (result.success) {
        setBriefs(result.briefs);
      }
    } catch (error) {
      console.error('Error loading briefs:', error);
    }
  };

  const handleManualAdd = async () => {
    if (!manualLinks.trim()) {
      toast.error('Please paste at least one URL');
      return;
    }

    const urlList = manualLinks.split('\n')
      .map(url => url.trim())
      .filter(url => url && (url.includes('tiktok.com') || url.includes('instagram.com')));

    if (urlList.length === 0) {
      toast.error('No valid URLs found');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/trend-spotter/library/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: urlList, userId })
      });

      const result = await response.json();
      if (result.success) {
        toast.success(`Adding ${urlList.length} videos to library...`);
        setManualLinks('');
        setShowManualAddModal(false);
        // Poll for completion
        setTimeout(() => loadLibrary(), 5000);
      } else {
        toast.error(result.error || 'Failed to add videos');
      }
    } catch (error) {
      console.error('Error adding videos:', error);
      toast.error('Failed to add videos');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSyncBookmarks = () => {
    // Open Chrome extension page
    const extensionUrl = 'https://chromewebstore.google.com/detail/trend-spotter-tiktok-inst/mbialoaibhbcocebllkmlecfmnoaeeij';
    window.open(extensionUrl, '_blank');
    toast.info('Opening Chrome Web Store to install the extension');
  };

  const handleSubmitTrend = async () => {
    if (selectedVideos.size < 3) {
      toast.error('Please select at least 3 videos to create a trend');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/trend-spotter/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoIds: Array.from(selectedVideos),
          userId
        })
      });

      const result = await response.json();
      if (result.success) {
        toast.success('Trend submitted! It will be pending until approved.');
        setSelectedVideos(new Set());
        loadTrends();
        setView('trends');
      } else {
        toast.error(result.error || 'Failed to submit trend');
      }
    } catch (error) {
      console.error('Error submitting trend:', error);
      toast.error('Failed to submit trend');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleVideoSelection = (id) => {
    setSelectedVideos(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveBrief = async (briefData) => {
    try {
      const response = await fetch('/api/trend-spotter/content-board/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...briefData,
          userId
        })
      });

      const result = await response.json();
      if (result.success) {
        toast.success('Brief saved!');
        setShowBriefModal(false);
        setSelectedBrief(null);
        loadBriefs();
      } else {
        toast.error(result.error || 'Failed to save brief');
      }
    } catch (error) {
      console.error('Error saving brief:', error);
      toast.error('Failed to save brief');
    }
  };

  // Library View
  if (view === 'library') {
    return (
      <div className="min-h-screen bg-zinc-950 text-white p-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-3xl font-bold mb-2">Video Library</h1>
              <p className="text-zinc-400">{libraryVideos.length} videos saved</p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowSyncModal(true)}
                className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 rounded-lg flex items-center gap-2"
              >
                <BookOpen className="h-4 w-4" />
                Sync Bookmarks
              </button>
              <button
                onClick={() => setShowManualAddModal(true)}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 rounded-lg flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                Manual Add
              </button>
            </div>
          </div>

          {selectedVideos.size > 0 && (
            <div className="mb-4 p-4 bg-cyan-500/20 border border-cyan-500/30 rounded-lg flex items-center justify-between">
              <span className="text-cyan-300">
                {selectedVideos.size} video{selectedVideos.size !== 1 ? 's' : ''} selected
                {selectedVideos.size < 3 && ` (need ${3 - selectedVideos.size} more for trend)`}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => setSelectedVideos(new Set())}
                  className="px-3 py-1 text-sm bg-zinc-800 hover:bg-zinc-700 rounded"
                >
                  Clear
                </button>
                {selectedVideos.size >= 3 && (
                  <button
                    onClick={handleSubmitTrend}
                    disabled={isLoading}
                    className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 rounded-lg font-medium"
                  >
                    Submit Trend
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {libraryVideos.map(video => (
              <div
                key={video.id}
                onClick={() => toggleVideoSelection(video.id)}
                className={`relative p-2 rounded-lg border-2 cursor-pointer transition-all ${
                  selectedVideos.has(video.id)
                    ? 'border-cyan-500 bg-cyan-500/20'
                    : 'border-zinc-800 hover:border-zinc-700'
                }`}
              >
                {selectedVideos.has(video.id) && (
                  <div className="absolute top-2 right-2 w-6 h-6 bg-cyan-500 rounded-full flex items-center justify-center">
                    <CheckCircle className="h-4 w-4 text-white" />
                  </div>
                )}
                <div className="aspect-[9/16] bg-gradient-to-br from-violet-500 to-purple-600 rounded mb-2 flex items-center justify-center">
                  <Video className="h-8 w-8 text-white/50" />
                </div>
                <p className="text-xs text-zinc-400 truncate">{video.platform}</p>
              </div>
            ))}
          </div>

          {libraryVideos.length === 0 && (
            <div className="text-center py-12 text-zinc-400">
              <BookOpen className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No videos in library yet</p>
              <p className="text-sm mt-2">Sync bookmarks or add videos manually to get started</p>
            </div>
          )}
        </div>

        {/* Manual Add Modal */}
        {showManualAddModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
            <div className="bg-zinc-900 rounded-2xl border border-zinc-800 w-full max-w-lg">
              <div className="p-6 border-b border-zinc-800">
                <h2 className="text-xl font-bold">Add Videos Manually</h2>
                <p className="text-zinc-500 text-sm mt-1">Paste TikTok or Instagram video links</p>
              </div>
              <div className="p-6">
                <textarea
                  value={manualLinks}
                  onChange={(e) => setManualLinks(e.target.value)}
                  placeholder="https://www.tiktok.com/@user/video/123...\nhttps://www.instagram.com/reel/ABC...\n\nOne link per line"
                  rows={8}
                  className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl focus:outline-none focus:border-cyan-500 resize-none font-mono text-sm"
                />
              </div>
              <div className="p-6 border-t border-zinc-800 flex gap-3">
                <button
                  onClick={() => { setShowManualAddModal(false); setManualLinks(''); }}
                  className="flex-1 px-4 py-3 bg-zinc-800 hover:bg-zinc-700 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  onClick={handleManualAdd}
                  disabled={isLoading || !manualLinks.trim()}
                  className="flex-1 px-4 py-3 bg-cyan-500 hover:bg-cyan-400 disabled:bg-zinc-700 disabled:text-zinc-500 rounded-xl font-medium"
                >
                  {isLoading ? 'Adding...' : 'Add Videos'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sync Modal */}
        {showSyncModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
            <div className="bg-zinc-900 rounded-2xl border border-zinc-800 w-full max-w-md">
              <div className="p-6 border-b border-zinc-800">
                <h2 className="text-xl font-bold">Sync Bookmarks</h2>
                <p className="text-zinc-500 text-sm mt-1">Use the Chrome extension to sync your saved videos</p>
              </div>
              <div className="p-6">
                <button
                  onClick={handleSyncBookmarks}
                  className="w-full px-4 py-3 bg-cyan-500 hover:bg-cyan-400 rounded-xl font-medium"
                >
                  Open Chrome Extension
                </button>
              </div>
              <div className="p-6 border-t border-zinc-800">
                <button
                  onClick={() => setShowSyncModal(false)}
                  className="w-full px-4 py-3 bg-zinc-800 hover:bg-zinc-700 rounded-xl"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Trends View
  if (view === 'trends') {
    return (
      <div className="min-h-screen bg-zinc-950 text-white p-6">
        <div className="max-w-7xl mx-auto">
          <div className="mb-6">
            <h1 className="text-3xl font-bold mb-2">Trends</h1>
            <p className="text-zinc-400">{trends.length} trends available</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {trends.map(trend => (
              <div
                key={trend.id}
                className="p-6 bg-zinc-900 rounded-xl border border-zinc-800 hover:border-cyan-500/50 transition-colors"
              >
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h3 className="text-lg font-semibold mb-1">{trend.trend_name}</h3>
                    {trend.status === 'pending' && (
                      <span className="text-xs px-2 py-1 bg-amber-500/20 text-amber-400 rounded">Pending</span>
                    )}
                    {trend.status === 'approved' && (
                      <span className="text-xs px-2 py-1 bg-green-500/20 text-green-400 rounded">Approved</span>
                    )}
                  </div>
                </div>
                <p className="text-sm text-zinc-400 mb-4">{trend.video_count} videos</p>
                {trend.hook && typeof trend.hook === 'object' && (
                  <div className="text-sm text-zinc-300">
                    <p className="mb-1">Hook: {trend.hook.text_overlay || trend.hook.visual}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Content Board View
  if (view === 'board') {
    const columns = [
      { id: 'ideas', title: '💡 Ideas', color: 'cyan' },
      { id: 'inProgress', title: '🎬 In Progress', color: 'yellow' },
      { id: 'readyToPost', title: '✅ Ready to Post', color: 'green' },
      { id: 'posted', title: '📤 Posted', color: 'zinc' }
    ];

    const briefsByStatus = {
      ideas: briefs.filter(b => b.status === 'ideas'),
      inProgress: briefs.filter(b => b.status === 'inProgress'),
      readyToPost: briefs.filter(b => b.status === 'readyToPost'),
      posted: briefs.filter(b => b.status === 'posted')
    };

    return (
      <div className="min-h-screen bg-zinc-950 text-white p-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-3xl font-bold mb-2">Content Board</h1>
              <p className="text-zinc-400">{briefs.length} briefs</p>
            </div>
            <button
              onClick={() => {
                setSelectedBrief({ angle: '', shots: [], caption: '', notes: '', status: 'ideas' });
                setShowBriefModal(true);
              }}
              className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 rounded-lg flex items-center gap-2"
            >
              <Plus className="h-4 w-4" />
              New Brief
            </button>
          </div>

          <div className="grid grid-cols-4 gap-4">
            {columns.map(column => (
              <div key={column.id} className="bg-zinc-900/50 rounded-xl border border-zinc-800">
                <div className="p-4 border-b border-zinc-800">
                  <h3 className="font-semibold">{column.title}</h3>
                  <span className="text-sm text-zinc-500">{briefsByStatus[column.id]?.length || 0}</span>
                </div>
                <div className="p-3 space-y-3 min-h-[400px]">
                  {briefsByStatus[column.id]?.map(brief => (
                    <div
                      key={brief.id}
                      onClick={() => {
                        setSelectedBrief(brief);
                        setShowBriefModal(true);
                      }}
                      className="p-4 bg-zinc-800 rounded-xl cursor-pointer hover:bg-zinc-750 hover:ring-1 hover:ring-cyan-500/30 transition-all"
                    >
                      <p className="font-medium mb-2">{brief.angle}</p>
                      {brief.shots && brief.shots.length > 0 && (
                        <div className="text-xs text-zinc-500 mb-2">
                          {brief.shots.slice(0, 2).map((shot, i) => (
                            <div key={i}>→ {shot}</div>
                          ))}
                        </div>
                      )}
                      {brief.caption && (
                        <p className="text-xs text-cyan-400/70 truncate">"{brief.caption}"</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Brief Detail Modal */}
        {showBriefModal && selectedBrief && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
            <div className="bg-zinc-900 rounded-2xl border border-zinc-800 w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
              <div className="p-6 border-b border-zinc-800 flex items-start justify-between">
                <h2 className="text-xl font-bold">Brief Details</h2>
                <button
                  onClick={() => {
                    setShowBriefModal(false);
                    setSelectedBrief(null);
                  }}
                  className="p-2 hover:bg-zinc-800 rounded-lg"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-6">
                <div className="space-y-4">
                  <div>
                    <label className="text-sm font-medium text-zinc-400 mb-2 block">Angle / Concept</label>
                    <input
                      type="text"
                      value={selectedBrief.angle || ''}
                      onChange={(e) => setSelectedBrief({ ...selectedBrief, angle: e.target.value })}
                      className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-zinc-400 mb-2 block">Shot List (one per line)</label>
                    <textarea
                      value={Array.isArray(selectedBrief.shots) ? selectedBrief.shots.join('\n') : ''}
                      onChange={(e) => setSelectedBrief({ ...selectedBrief, shots: e.target.value.split('\n').filter(s => s.trim()) })}
                      rows={4}
                      className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl focus:outline-none focus:border-cyan-500 resize-none"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-zinc-400 mb-2 block">Caption</label>
                    <input
                      type="text"
                      value={selectedBrief.caption || ''}
                      onChange={(e) => setSelectedBrief({ ...selectedBrief, caption: e.target.value })}
                      className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-zinc-400 mb-2 block">Production Notes</label>
                    <textarea
                      value={selectedBrief.notes || ''}
                      onChange={(e) => setSelectedBrief({ ...selectedBrief, notes: e.target.value })}
                      rows={3}
                      className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl focus:outline-none focus:border-cyan-500 resize-none"
                    />
                  </div>
                </div>
              </div>
              <div className="p-6 border-t border-zinc-800 flex gap-3">
                <button
                  onClick={() => {
                    setShowBriefModal(false);
                    setSelectedBrief(null);
                  }}
                  className="flex-1 px-4 py-3 bg-zinc-800 hover:bg-zinc-700 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleSaveBrief(selectedBrief)}
                  className="flex-1 px-4 py-3 bg-cyan-500 hover:bg-cyan-400 rounded-xl font-medium"
                >
                  Save Brief
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Navigation Tabs
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <div className="border-b border-zinc-800 bg-zinc-900/50 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Sparkles className="h-8 w-8 text-emerald-400" />
              <h1 className="text-2xl font-bold">Trend Spotter</h1>
            </div>
            <div className="flex items-center gap-1 bg-zinc-800 rounded-lg p-1">
              <button
                onClick={() => setView('library')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                  view === 'library' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                📋 Library
              </button>
              <button
                onClick={() => setView('trends')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                  view === 'trends' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                📈 Trends
              </button>
              <button
                onClick={() => setView('board')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                  view === 'board' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                📝 Board
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TrendSpotterNew;





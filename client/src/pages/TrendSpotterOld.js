import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Sparkles, Plus, X, Loader2, Download, TrendingUp, Video, Music, Palette, Heart, FileText, Hash, CheckCircle, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';

const TrendSpotter = () => {
  const { getAccountId } = useAuth();
  const [urls, setUrls] = useState(['']);
  const [isProcessing, setIsProcessing] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [progress, setProgress] = useState(0);
  const [estimatedTimeRemaining, setEstimatedTimeRemaining] = useState(0);
  const [runningJobs, setRunningJobs] = useState([]);

  useEffect(() => {
    loadTemplates();
    const interval = startJobPolling();
    
    // Check for templateId in URL params (from Chrome extension)
    const urlParams = new URLSearchParams(window.location.search);
    const templateId = urlParams.get('templateId');
    if (templateId) {
      // Load the template after a short delay to ensure it's created
      setTimeout(() => {
        loadTemplateById(templateId);
      }, 2000);
    }
    
    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, []);

  const loadTemplates = async () => {
    setIsLoadingTemplates(true);
    try {
      const response = await fetch('/api/trend-spotter/templates');
      const result = await response.json();
      if (result.success) {
        setTemplates(result.templates);
      }
    } catch (error) {
      console.error('Error loading templates:', error);
      toast.error('Failed to load templates');
    } finally {
      setIsLoadingTemplates(false);
    }
  };

  const loadTemplateById = async (id) => {
    try {
      const response = await fetch(`/api/trend-spotter/templates/${id}`);
      const result = await response.json();
      if (result.success) {
        setSelectedTemplate({ ...result.template, videos: result.videos });
        toast.success('Template loaded!');
      }
    } catch (error) {
      console.error('Error loading template:', error);
    }
  };

  const checkRunningJobs = async () => {
    try {
      const response = await fetch('/api/trend-spotter/jobs');
      const result = await response.json();
      if (result.success && result.jobs) {
        setRunningJobs(result.jobs);
        
        // Check if any jobs completed and reload templates
        const completedJobs = result.jobs.filter(job => job.status === 'completed' && job.templateId);
        if (completedJobs.length > 0) {
          loadTemplates();
          // Auto-load the first completed template
          if (!selectedTemplate && completedJobs[0].templateId) {
            loadTemplateById(completedJobs[0].templateId);
          }
        }
      }
    } catch (error) {
      console.error('Error checking running jobs:', error);
    }
  };

  const startJobPolling = () => {
    // Check immediately
    checkRunningJobs();
    
    // Then poll every 3 seconds
    const interval = setInterval(() => {
      checkRunningJobs();
    }, 3000);
    
    return interval;
  };

  const handleUrlChange = (index, value) => {
    const newUrls = [...urls];
    newUrls[index] = value;
    setUrls(newUrls);
  };

  const addUrlField = () => {
    setUrls([...urls, '']);
  };

  const removeUrlField = (index) => {
    if (urls.length > 1) {
      const newUrls = urls.filter((_, i) => i !== index);
      setUrls(newUrls);
    }
  };

  const handleBulkEdit = () => {
    const text = window.prompt('Paste URLs (one per line or separated by tabs):');
    if (text) {
      const urlList = text
        .split(/[\n\t]/)
        .map(url => url.trim())
        .filter(url => url && (url.includes('tiktok.com') || url.includes('instagram.com')));
      
      if (urlList.length > 0) {
        setUrls(urlList);
        toast.success(`Loaded ${urlList.length} URLs`);
      } else {
        toast.error('No valid URLs found');
      }
    }
  };

  const removeEmptyFields = () => {
    const filtered = urls.filter(url => url.trim());
    if (filtered.length === 0) filtered.push('');
    setUrls(filtered);
  };

  const handleProcess = async () => {
    const validUrls = urls.filter(url => {
      const trimmed = url.trim();
      return trimmed && (trimmed.includes('tiktok.com') || trimmed.includes('instagram.com'));
    });

    if (validUrls.length === 0) {
      toast.error('Please provide at least one valid TikTok or Instagram URL');
      return;
    }

    setIsProcessing(true);
    setProgress(0);
    
    // Calculate estimated time: 6 videos = 2 minutes (120 seconds), so ~20 seconds per video
    // Minimum 1 minute (60 seconds)
    const videoCount = validUrls.length;
    const estimatedTotalSeconds = Math.max(60, videoCount * 20);
    setEstimatedTimeRemaining(estimatedTotalSeconds);

    // Start progress simulation
    const progressInterval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 95) return prev; // Cap at 95% until actual completion
        const increment = 100 / (estimatedTotalSeconds / 0.5); // Update every 0.5 seconds
        return Math.min(95, prev + increment);
      });
      
      setEstimatedTimeRemaining(prev => {
        const newTime = Math.max(0, prev - 0.5);
        return newTime;
      });
    }, 500); // Update every 0.5 seconds

    try {
      const accountId = getAccountId();
      const response = await fetch('/api/trend-spotter/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          urls: validUrls,
          userId: accountId
        })
      });

      const result = await response.json();
      
      // Complete the progress bar
      clearInterval(progressInterval);
      setProgress(100);
      
      // Wait a moment to show 100% before resetting
      await new Promise(resolve => setTimeout(resolve, 500));
      
      if (result.success) {
        toast.success(`Trend template created successfully!`);
        await loadTemplates();
        if (result.templateId) {
          loadTemplateDetails(result.templateId);
        }
        // Clear URLs
        setUrls(['']);
      } else {
        toast.error(result.error || 'Failed to process URLs');
      }
    } catch (error) {
      console.error('Error processing URLs:', error);
      clearInterval(progressInterval);
      toast.error('Failed to process URLs. Please try again.');
    } finally {
      setIsProcessing(false);
      setProgress(0);
      setEstimatedTimeRemaining(0);
    }
  };

  const loadTemplateDetails = async (templateId) => {
    try {
      const response = await fetch(`/api/trend-spotter/templates/${templateId}`);
      const result = await response.json();
      if (result.success) {
        setSelectedTemplate(result);
      }
    } catch (error) {
      console.error('Error loading template details:', error);
    }
  };

  const handleDeleteTemplate = async (templateId) => {
    if (!window.confirm('Are you sure you want to delete this template?')) return;

    try {
      const response = await fetch(`/api/trend-spotter/templates/${templateId}`, {
        method: 'DELETE'
      });
      const result = await response.json();
      if (result.success) {
        toast.success('Template deleted');
        loadTemplates();
        if (selectedTemplate?.template?.id === templateId) {
          setSelectedTemplate(null);
        }
      }
    } catch (error) {
      console.error('Error deleting template:', error);
      toast.error('Failed to delete template');
    }
  };

  const validUrlCount = urls.filter(url => {
    const trimmed = url.trim();
    return trimmed && (trimmed.includes('tiktok.com') || trimmed.includes('instagram.com'));
  }).length;

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-white p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center space-x-3 mb-2">
            <Sparkles className="h-8 w-8 text-emerald-400" />
            <h1 className="text-4xl font-bold bg-gradient-to-r from-emerald-400 to-teal-400 bg-clip-text text-transparent">
              Trend Spotter
            </h1>
          </div>
          <p className="text-zinc-400 text-lg">
            Discover trending patterns from TikTok and Instagram videos
          </p>
        </div>

        {/* Running Jobs Banner */}
        {runningJobs.length > 0 && (
          <div className="mb-6 p-4 bg-gradient-to-r from-emerald-500/20 to-teal-500/20 border border-emerald-500/30 rounded-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <Loader2 className="h-5 w-5 text-emerald-400 animate-spin" />
                <div>
                  <p className="text-sm font-medium text-emerald-400">
                    {runningJobs.length} {runningJobs.length === 1 ? 'job' : 'jobs'} running from Chrome Extension
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">
                    Processing {runningJobs.reduce((sum, job) => sum + (job.videoCount || 0), 0)} videos...
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                {runningJobs.map((job, idx) => (
                  <div key={job.id} className="flex items-center space-x-1">
                    <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
                    <span className="text-xs text-zinc-400">
                      {job.videoCount || 0} videos
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: URL Input */}
          <div className="bg-zinc-900/50 backdrop-blur-sm rounded-2xl p-6 border border-zinc-800">
            <div className="mb-6">
              <h2 className="text-xl font-semibold mb-2 flex items-center">
                <Video className="h-5 w-5 mr-2 text-emerald-400" />
                Direct URLs for scraping specific videos
                <span className="ml-2 text-sm text-zinc-500">(optional)</span>
              </h2>
              <p className="text-sm text-zinc-400 mb-4">
                {validUrlCount} {validUrlCount === 1 ? 'item' : 'items'}
              </p>
            </div>

            <div className="space-y-3 mb-4 max-h-96 overflow-y-auto">
              {urls.map((url, index) => (
                <div key={index} className="flex items-center space-x-2">
                  <span className="text-zinc-500 text-sm w-6">{index + 1}.</span>
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => handleUrlChange(index, e.target.value)}
                    placeholder="https://www.tiktok.com/@username/video/..."
                    className="flex-1 px-4 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {urls.length > 1 && (
                    <button
                      onClick={() => removeUrlField(index)}
                      className="p-2 text-red-400 hover:text-red-300 transition-colors"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 mb-6">
              <button
                onClick={addUrlField}
                className="flex items-center space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>Add</span>
              </button>
              <button
                onClick={handleBulkEdit}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors"
              >
                Bulk edit
              </button>
              <button
                onClick={removeEmptyFields}
                disabled={urls.every(url => url.trim())}
                className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Remove empty fields
              </button>
            </div>

            {/* Progress Bar */}
            {isProcessing && (
              <div className="mb-4 p-4 bg-zinc-800/50 rounded-lg border border-zinc-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-emerald-400">Generating Trend Template...</span>
                  <span className="text-sm text-zinc-400">{Math.round(progress)}%</span>
                </div>
                <div className="w-full bg-zinc-700 rounded-full h-2.5 mb-2">
                  <div
                    className="bg-gradient-to-r from-emerald-500 to-teal-500 h-2.5 rounded-full transition-all duration-500 ease-out"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>{validUrlCount} {validUrlCount === 1 ? 'video' : 'videos'} being processed</span>
                  <span>
                    {estimatedTimeRemaining > 0
                      ? `~${Math.ceil(estimatedTimeRemaining)}s remaining`
                      : 'Almost done...'}
                  </span>
                </div>
              </div>
            )}

            <button
              onClick={handleProcess}
              disabled={isProcessing || validUrlCount === 0}
              className="w-full py-3 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 rounded-lg font-semibold transition-all transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none flex items-center justify-center space-x-2"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-5 w-5" />
                  <span>Generate Trend Template</span>
                </>
              )}
            </button>
          </div>

          {/* Right: Templates List */}
          <div className="bg-zinc-900/50 backdrop-blur-sm rounded-2xl p-6 border border-zinc-800">
            <h2 className="text-xl font-semibold mb-4 flex items-center">
              <TrendingUp className="h-5 w-5 mr-2 text-emerald-400" />
              Trend Templates
            </h2>

            {isLoadingTemplates ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
              </div>
            ) : templates.length === 0 ? (
              <div className="text-center py-12 text-zinc-400">
                <Sparkles className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No templates yet. Create your first trend template!</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[600px] overflow-y-auto">
                {templates.map((template) => (
                  <div
                    key={template.id}
                    className="p-4 bg-zinc-800/50 rounded-lg border border-zinc-700 hover:border-emerald-500/50 transition-colors cursor-pointer"
                    onClick={() => loadTemplateDetails(template.id)}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h3 className="font-semibold text-emerald-400 mb-1">
                          {template.trend_name}
                        </h3>
                        <div className="flex items-center space-x-4 text-sm text-zinc-400 mb-2">
                          <span className="flex items-center">
                            <Video className="h-4 w-4 mr-1" />
                            {template.video_count} videos
                          </span>
                          <span className="flex items-center">
                            <CheckCircle className="h-4 w-4 mr-1" />
                            {template.pattern_strength} strength
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500">
                          {new Date(template.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTemplate(template.id);
                        }}
                        className="p-2 text-red-400 hover:text-red-300 transition-colors"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Template Details Modal */}
        {selectedTemplate && (
          <div className="mt-6 bg-zinc-900/50 backdrop-blur-sm rounded-2xl p-6 border border-zinc-800">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h2 className="text-2xl font-bold text-emerald-400 mb-2">
                  {selectedTemplate.template.trend_name}
                </h2>
                <p className="text-zinc-400">
                  Pattern Strength: <span className="text-white">{selectedTemplate.template.pattern_strength}</span>
                </p>
              </div>
              <button
                onClick={() => setSelectedTemplate(null)}
                className="p-2 text-zinc-400 hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Sound Information */}
              <div className="space-y-4">
                <div className="p-4 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center mb-2">
                    <Music className="h-5 w-5 mr-2 text-emerald-400" />
                    <h3 className="font-semibold">TikTok Sound</h3>
                  </div>
                  <p className="text-zinc-300 text-sm">{selectedTemplate.template.sound_tt || 'N/A'}</p>
                </div>

                <div className="p-4 bg-zinc-800/50 rounded-lg">
                  <div className="flex items-center mb-2">
                    <Music className="h-5 w-5 mr-2 text-emerald-400" />
                    <h3 className="font-semibold">Instagram Sound</h3>
                  </div>
                  <p className="text-zinc-300 text-sm">{selectedTemplate.template.sound_ig || 'N/A'}</p>
                </div>
              </div>

              {/* Visual Style */}
              <div className="p-4 bg-zinc-800/50 rounded-lg">
                <div className="flex items-center mb-2">
                  <Palette className="h-5 w-5 mr-2 text-emerald-400" />
                  <h3 className="font-semibold">Visual Style</h3>
                </div>
                <p className="text-zinc-300 text-sm">{selectedTemplate.template.visual_style || 'N/A'}</p>
              </div>

              {/* Emotional Arc */}
              <div className="p-4 bg-zinc-800/50 rounded-lg">
                <div className="flex items-center mb-2">
                  <Heart className="h-5 w-5 mr-2 text-emerald-400" />
                  <h3 className="font-semibold">Emotional Arc</h3>
                </div>
                <p className="text-zinc-300 text-sm">{selectedTemplate.template.emotional_arc || 'N/A'}</p>
              </div>

              {/* Caption Template */}
              <div className="p-4 bg-zinc-800/50 rounded-lg">
                <div className="flex items-center mb-2">
                  <FileText className="h-5 w-5 mr-2 text-emerald-400" />
                  <h3 className="font-semibold">Caption Template</h3>
                </div>
                <p className="text-zinc-300 text-sm whitespace-pre-wrap">{selectedTemplate.template.caption_template || 'N/A'}</p>
              </div>

              {/* Hashtags */}
              <div className="p-4 bg-zinc-800/50 rounded-lg md:col-span-2">
                <div className="flex items-center mb-2">
                  <Hash className="h-5 w-5 mr-2 text-emerald-400" />
                  <h3 className="font-semibold">Hashtags</h3>
                </div>
                <p className="text-zinc-300 text-sm">{selectedTemplate.template.hashtags || 'N/A'}</p>
              </div>
            </div>

            {/* Video Analyses */}
            {selectedTemplate.videos && selectedTemplate.videos.length > 0 && (
              <div className="mt-6">
                <h3 className="text-lg font-semibold mb-4">Video Analyses ({selectedTemplate.videos.length})</h3>
                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {selectedTemplate.videos.map((video, index) => (
                    <div key={video.id} className="p-4 bg-zinc-800/50 rounded-lg border border-zinc-700">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm text-zinc-400">Video {index + 1}</span>
                        <span className="text-xs text-zinc-500">{video.platform}</span>
                      </div>
                      <a
                        href={video.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-400 hover:text-emerald-300 text-sm break-all"
                      >
                        {video.source_url}
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default TrendSpotter;


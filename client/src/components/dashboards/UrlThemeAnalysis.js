import React, { useState, useEffect, useCallback, useRef } from 'react';
import genericClusteringService from '../../services/genericClusteringService';
import { useAuth } from '../../contexts/AuthContext';

const UrlThemeAnalysis = ({ filters }) => {
  const { getAccountId } = useAuth();
  const [urlData, setUrlData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [triggerAnalysis, setTriggerAnalysis] = useState(0);
  const [previewModal, setPreviewModal] = useState({ isOpen: false, assetUrl: '', mediaFormat: '', adName: '' });
  const isInitialMount = useRef(true);
  const debounceTimeoutRef = useRef(null);
  const abortControllerRef = useRef(null);

  // Generate date range condition from filters
  const getDateRange = () => {
    // Use timezone-aware CURRENT_DATE to match dashboard table and time series chart
    if (filters?.dateRange && typeof filters.dateRange === 'number') {
      return `>= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '${filters.dateRange} days'`;
    }
    return `>= (CURRENT_DATE AT TIME ZONE 'America/Los_Angeles')::date - INTERVAL '90 days'`;
  };

  // Generate ad name filter from filters
  const getAdNameFilter = () => {
    if (filters?.adNameFilterKeywords && filters.adNameFilterKeywords.length > 0) {
      return {
        keywords: filters.adNameFilterKeywords.filter(k => k.trim()),
        logic: filters.adNameFilterLogic || 'AND',
        mode: filters.adNameFilterMode || 'include'
      };
    }
    return null;
  };

  // Auto-generate analysis when component mounts or parameters change
  useEffect(() => {
    const accountId = getAccountId();
    if (!accountId) return;
    
    const dateRange = getDateRange();
    const adNameFilter = getAdNameFilter();
    
    // Trigger analysis with a small delay to avoid excessive calls
    const timeoutId = setTimeout(() => {
      setTriggerAnalysis(prev => prev + 1);
    }, 100);
    
    return () => clearTimeout(timeoutId);
  }, [filters, getAccountId]);

  // Separate effect that actually runs the analysis when triggered
  useEffect(() => {
    if (triggerAnalysis === 0) return; // Skip initial render
    
    // Clear any existing timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }
    
    // Set up abort controller for this request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    
    // Debounce the analysis call
    debounceTimeoutRef.current = setTimeout(() => {
      generateUrlAnalysis();
    }, 500);
    
    // Cleanup on unmount
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, [triggerAnalysis]);

  // Generate URL analysis
  const generateUrlAnalysis = useCallback(async () => {
    const accountId = getAccountId();
    if (!accountId) return;
    
    setLoading(true);
    setError(null);
    
    try {
      const dateRange = getDateRange();
      const adNameFilter = getAdNameFilter();
      
      console.log('🔍 Starting URL analysis with:', { accountId, dateRange, adNameFilter });
      
      const result = await genericClusteringService.getComprehensiveAnalysis(
        accountId,
        dateRange,
        adNameFilter,
        'url'
      );
      
      console.log('🔍 URL analysis result:', result);
      setUrlData(result);
      
    } catch (err) {
      console.error('Error generating URL analysis:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getAccountId, filters]);

  // State for top ROAS ads per cluster
  const [topROASAds, setTopROASAds] = useState({});

  // Get top ROAS ads for a cluster
  const getTopROASAds = (cluster) => {
    if (!cluster.ads || cluster.ads.length === 0) return [];
    
    const clusterKey = cluster.theme_name || cluster.name;
    const ads = topROASAds[clusterKey] || [];
    console.log('🔍 getTopROASAds called for cluster:', clusterKey, 'ads count:', ads.length);
    console.log('🔍 Video ads in cluster:', ads.filter(ad => ad.mediaFormat === 'Video'));
    return ads;
  };

  // Fetch top ROAS ads for all clusters
  const fetchTopROASAds = async (clusters) => {
    console.log('🔍 fetchTopROASAds called with clusters:', clusters.length);
    if (!clusters || clusters.length === 0) return;
    
    const adsByCluster = {};
    
    for (const cluster of clusters) {
      if (cluster.ads && cluster.ads.length > 0) {
        console.log('🔍 Processing cluster:', cluster.theme_name || cluster.name, 'with', cluster.ads.length, 'ads');
        try {
          const topAds = await genericClusteringService.getTopAdsByMetric(cluster.ads, 3, 'roas');
          console.log('🔍 API returned', topAds.length, 'ads for cluster');
          const clusterKey = cluster.theme_name || cluster.name;
          adsByCluster[clusterKey] = topAds.map(ad => {
            console.log('🔍 All Ad Debug:', {
              adName: ad.ad_name,
              assetUrl: ad.asset_url,
              mediaFormat: ad.media_format,
              hasAssetUrl: !!ad.asset_url,
              assetUrlLength: ad.asset_url?.length || 0,
              assetUrlPreview: ad.asset_url?.substring(0, 50) + '...'
            });
            return {
              adName: ad.ad_name,
              roas: parseFloat(ad.roas).toFixed(1),
              assetUrl: ad.asset_url,
              mediaFormat: ad.media_format,
              copyText: ad.headline || ad.primary_text || ad.audio_text_content || ad.text_overlay_content || ad.description
            };
          });
        } catch (error) {
          console.error('Error fetching top ROAS ads for cluster:', error);
          const clusterKey = cluster.theme_name || cluster.name;
          adsByCluster[clusterKey] = [];
        }
      }
    }
    
    console.log('🔍 Setting topROASAds state with:', Object.keys(adsByCluster));
    setTopROASAds(adsByCluster);
  };

  // Thumbnail component for displaying ad assets
  const renderThumbnail = (assetUrl, mediaFormat, adName, className = "w-16 h-16") => {
    if (!assetUrl) {
      return (
        <div className={`${className} bg-gray-100 rounded-lg flex items-center justify-center`}>
          <span className="text-xs text-gray-500 text-center">No Asset</span>
        </div>
      );
    }

    if (mediaFormat === 'Video') {
      console.log('🔍 Rendering video element for:', assetUrl);
      return (
        <div 
          className={`${className} relative bg-gray-200 rounded-lg overflow-hidden cursor-pointer hover:scale-105 transition-transform`}
          onClick={() => setPreviewModal({ isOpen: true, assetUrl, mediaFormat, adName })}
          title={`Click to preview ${adName}`}
        >
          <video
            src={assetUrl}
            className="w-full h-full object-cover"
            preload="auto"
            muted
            playsInline
            controls={false}
            onLoadStart={() => console.log('🔍 Video load start:', assetUrl)}
            onLoadedData={() => console.log('🔍 Video loaded data:', assetUrl)}
            onCanPlay={() => console.log('🔍 Video can play:', assetUrl)}
            onError={(e) => {
              console.log('🔍 Video error:', assetUrl, e);
              e.target.style.display = 'none';
              e.target.nextSibling.style.display = 'flex';
            }}
            onLoad={() => console.log('🔍 Video load event:', assetUrl)}
            onLoadedMetadata={() => console.log('🔍 Video loaded metadata:', assetUrl)}
          />
          <div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center text-white text-2xl">
            ▶️
          </div>
          <div 
            className="absolute inset-0 bg-gray-200 flex items-center justify-center text-gray-400 text-xs hidden"
          >
            Click to View
          </div>
        </div>
      );
    }

    return (
      <img 
        src={assetUrl} 
        alt={adName}
        className={`${className} object-cover rounded cursor-pointer hover:opacity-80 transition-opacity`}
        onClick={() => setPreviewModal({ isOpen: true, assetUrl, mediaFormat, adName })}
        onError={(e) => {
          e.target.style.display = 'none';
          e.target.nextSibling.style.display = 'flex';
        }}
      />
    );
  };

  // Fetch top ROAS ads when URL data is loaded
  useEffect(() => {
    if (urlData?.clusters && urlData.clusters.length > 0) {
      fetchTopROASAds(urlData.clusters);
    }
  }, [urlData]);

  // Handle ESC key for modal
  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape' && previewModal.isOpen) {
        setPreviewModal({ isOpen: false, assetUrl: '', mediaFormat: '', adName: '' });
      }
    };

    if (previewModal.isOpen) {
      document.addEventListener('keydown', handleEsc);
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = 'unset';
    };
  }, [previewModal.isOpen]);

  const closeModal = () => {
    setPreviewModal({ isOpen: false, assetUrl: '', mediaFormat: '', adName: '' });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Analyzing URL patterns...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
        <h3 className="text-lg font-semibold text-red-800 mb-2">Analysis Error</h3>
        <p className="text-red-600 mb-4">{error}</p>
        <button
          onClick={generateUrlAnalysis}
          className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
        >
          Retry Analysis
        </button>
      </div>
    );
  }

  if (!urlData || !urlData.clusters || urlData.clusters.length === 0) {
    return (
      <div className="text-center py-12">
        <h3 className="text-lg font-semibold text-gray-800 mb-2">No URL Clusters Found</h3>
        <p className="text-gray-600 mb-4">No URL patterns were detected in your ad data.</p>
        <button
          onClick={generateUrlAnalysis}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
        >
          Generate Analysis
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg p-6">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">🔗 URL Theme Analysis</h2>
        <p className="text-gray-700">
          Discover patterns in your landing page URLs and group ads by product categories, campaigns, and themes.
        </p>
        <div className="mt-4 flex items-center space-x-6 text-sm text-gray-600">
          <span>📊 {urlData.clusters.length} URL clusters found</span>
          <span>🎯 {urlData.clusters.reduce((sum, cluster) => sum + (cluster.ads?.length || 0), 0)} total ads analyzed</span>
        </div>
      </div>

      {/* Clusters */}
      <div className="space-y-6">
        {urlData.clusters.map((cluster, index) => (
          <div key={index} className="bg-white border border-gray-200 rounded-lg shadow-sm hover:shadow-md transition-shadow">
            {/* Cluster Header */}
            <div className="p-6 border-b border-gray-200">
              <div className="flex justify-between items-start mb-4">
                <div className="flex-1">
                  <h3 className="text-xl font-semibold text-gray-900 mb-2">{cluster.name}</h3>
                  <p className="text-gray-600 mb-3">{cluster.description}</p>
                  
                  {/* Characteristics */}
                  {cluster.characteristics && cluster.characteristics.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-3">
                      {cluster.characteristics.map((char, idx) => (
                        <span key={idx} className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm">
                          {char}
                        </span>
                      ))}
                    </div>
                  )}
                  
                  {/* URL Types and Themes */}
                  <div className="flex flex-wrap gap-4 text-sm text-gray-600">
                    {cluster.url_types && cluster.url_types.length > 0 && (
                      <span>🏷️ <strong>Types:</strong> {cluster.url_types.join(', ')}</span>
                    )}
                    {cluster.common_themes && cluster.common_themes.length > 0 && (
                      <span>🎨 <strong>Themes:</strong> {cluster.common_themes.join(', ')}</span>
                    )}
                  </div>
                </div>
                
                <div className="flex items-center space-x-3">
                  <span className="px-3 py-1 bg-green-100 text-green-800 rounded-full text-sm font-medium">
                    {cluster.ads?.length || 0} ads
                  </span>
                </div>
              </div>
              
              {/* Performance Metrics */}
              {cluster.performance && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-gray-50 rounded-lg">
                  <div className="text-center">
                    <div className="text-gray-500 text-xs uppercase tracking-wide">Avg ROAS</div>
                    <div className="text-lg font-semibold text-gray-900">{cluster.performance.avg_roas}x</div>
                  </div>
                  <div className="text-center">
                    <div className="text-gray-500 text-xs uppercase tracking-wide">Total Spend</div>
                    <div className="text-lg font-semibold text-gray-900">${parseFloat(cluster.performance.total_spend).toLocaleString()}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-gray-500 text-xs uppercase tracking-wide">Avg CTR</div>
                    <div className="text-lg font-semibold text-gray-900">{cluster.performance.avg_ctr}%</div>
                  </div>
                  <div className="text-center">
                    <div className="text-gray-500 text-xs uppercase tracking-wide">Avg CVR</div>
                    <div className="text-lg font-semibold text-gray-900">{cluster.performance.avg_cvr}%</div>
                  </div>
                </div>
              )}
            </div>

            {/* Copy Analytics - Top ROAS Ads */}
            {getTopROASAds(cluster).length > 0 && (
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 mb-4">
                <h4 className="text-sm font-semibold text-gray-800 mb-3">📊 Copy Analytics for this Theme</h4>
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <h4 className="text-sm font-semibold text-green-800 mb-3">🏆 Top ROAS Ads</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {getTopROASAds(cluster).slice(0, 3).map((ad, idx) => (
                      <div key={idx} className="bg-white rounded border border-green-200 p-3">
                        <div className="flex items-start space-x-3">
                          {/* Asset Preview */}
                          {ad.assetUrl && (
                            <div className="flex-shrink-0">
                              {renderThumbnail(
                                ad.assetUrl, 
                                ad.mediaFormat, 
                                ad.adName, 
                                "w-16 h-16"
                              )}
                            </div>
                          )}
                          
                          {/* Ad Info */}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-gray-800 mb-1 truncate">{ad.adName}</p>
                            <p className="text-xs text-green-600 font-semibold mb-2">ROAS: {ad.roas}x</p>
                            
                            {/* Copy Text */}
                            {ad.copyText && (
                              <div className="space-y-1">
                                {ad.copyText.split('\n').filter(line => line.trim()).slice(0, 2).map((line, lineIdx) => (
                                  <p key={lineIdx} className="text-xs text-gray-600 italic">"{line.trim()}"</p>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Preview Modal */}
      {previewModal.isOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-hidden">
            {/* Header */}
            <div className="flex justify-between items-center p-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900 truncate pr-4" title={previewModal.adName}>
                {previewModal.adName}
              </h3>
              <button
                onClick={closeModal}
                className="text-gray-400 hover:text-gray-600 transition-colors flex-shrink-0"
                title="Close"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            
            {/* Content */}
            <div className="p-4">
              {previewModal.mediaFormat === 'Video' ? (
                <video 
                  className="w-full h-auto max-h-[70vh] rounded-lg shadow-lg"
                  controls
                  autoPlay
                  preload="metadata"
                >
                  <source src={previewModal.assetUrl} type="video/mp4" />
                  Your browser does not support the video tag.
                </video>
              ) : (
                <img 
                  src={previewModal.assetUrl} 
                  alt={previewModal.adName}
                  className="w-full h-auto max-h-[70vh] object-contain rounded-lg shadow-lg"
                />
              )}
            </div>
            
            {/* Footer */}
            <div className="p-4 border-t border-gray-200 bg-gray-50">
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-600">
                  {previewModal.mediaFormat === 'Video' ? '🎥 Video Asset' : '🖼️ Image Asset'}
                </span>
                <div className="flex space-x-3">
                  <button
                    onClick={closeModal}
                    className="px-3 py-1 text-sm text-gray-600 hover:text-gray-800 border border-gray-300 rounded hover:bg-gray-100 transition-colors"
                  >
                    Close
                  </button>
                  <a
                    href={previewModal.assetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
                  >
                    Open in New Tab
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UrlThemeAnalysis;

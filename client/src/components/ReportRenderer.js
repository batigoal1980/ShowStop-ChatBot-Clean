import React, { useState } from 'react';
import { CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis } from 'recharts';
import { CheckCircle, XCircle, Palette, BarChart3, Sparkles, Play, Image, Maximize2, X, Calendar, TrendingUp, Eye, MousePointer, DollarSign, Users, Download, Share2, ArrowLeft } from 'lucide-react';
import ComparisonChart from './ComparisonChart';

// Custom formatter to display dollar values with commas
const formatDollar = (value) => `$${value.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;

// Format percentage values
const formatPercent = (value) => {
  if (typeof value !== 'number' || isNaN(value)) {
    return 'N/A';
  }
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
};

const ReportRenderer = ({ 
  reportData, 
  dashboardInfo, 
  aiInsights, 
  isGeneratingInsights = false,
  isShared = false,
  accountName = '',
  dateRange = '',
  sharedAt = null,
  expiresAt = null,
  accessCount = 0
}) => {
  const [activeTab, setActiveTab] = useState('overview');
  const [visualSubTab, setVisualSubTab] = useState('adTypes');
  const [fullscreenMedia, setFullscreenMedia] = useState(null);
  const [sortConfig, setSortConfig] = useState({ key: 'roas', direction: 'desc' });
  const [topPerformersSortConfig, setTopPerformersSortConfig] = useState({ key: 'roas', direction: 'desc' });

  // Handle Escape key to close fullscreen modal
  React.useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape' && fullscreenMedia) {
        setFullscreenMedia(null);
      }
    };

    if (fullscreenMedia) {
      document.addEventListener('keydown', handleEscape);
      return () => document.removeEventListener('keydown', handleEscape);
    }
  }, [fullscreenMedia]);

  // Media preview component with fullscreen support
  const MediaPreview = ({ url, title, isVideo = false }) => {
    const handleClick = () => {
      setFullscreenMedia({ url, title, type: isVideo ? 'video' : 'image' });
    };

    return (
      <div className="relative group">
        <div 
          className="w-40 h-32 bg-gray-200 rounded-lg overflow-hidden flex items-center justify-center cursor-pointer hover:scale-105 transition-transform"
          onClick={handleClick}
        >
          {isVideo ? (
            <video 
              src={url} 
              className="w-full h-full object-cover"
              controls
              preload="metadata"
              onError={(e) => {
                console.error('Video failed to load:', url);
                e.target.style.display = 'none';
              }}
            />
          ) : (
            <img 
              src={url} 
              alt={title}
              className="w-full h-full object-cover"
              onError={(e) => {
                console.error('Image failed to load:', url);
                e.target.style.display = 'none';
              }}
            />
          )}
          <div className="absolute inset-0 bg-black bg-opacity-30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            {isVideo ? <Play className="h-8 w-8 text-white" /> : <Maximize2 className="h-8 w-8 text-white" />}
          </div>
        </div>
      </div>
    );
  };

  // Render feature examples with images/videos
  const renderFeatureExamples = (featureName, item = null, isPositive = true) => {
    // If we have an item with asset URLs, use those
    if (item && item.assetUrls && item.assetUrls.length > 0) {
      const assetUrls = Array.isArray(item.assetUrls) ? item.assetUrls : [item.assetUrls];
      const mediaTypes = item.mediaTypes || [];
      
      // Filter out empty or null URLs - more robust filtering
      const validAssetUrls = assetUrls.filter(url => {
        if (!url) return false;
        if (typeof url !== 'string') return false;
        if (url.trim() === '') return false;
        if (url === 'null' || url === 'undefined') return false;
        return true;
      });
      
      if (validAssetUrls.length > 0) {
        return (
          <div className="mt-4">
            <h4 className="text-sm font-medium text-gray-700 mb-2">Examples:</h4>
            <div className="flex flex-wrap gap-2">
              {validAssetUrls.slice(0, 6).map((url, index) => {
                const isVideo = mediaTypes[index] === 'Video' || url.includes('.mp4') || url.includes('.mov');
                return (
                  <MediaPreview
                    key={index}
                    url={url}
                    title={`${featureName} example ${index + 1}`}
                    isVideo={isVideo}
                  />
                );
              })}
            </div>
          </div>
        );
      }
    }
    
    // Fallback to text description
    return (
      <div className="mt-2 text-sm text-gray-600">
        {isPositive ? '✅' : '❌'} {featureName}
      </div>
    );
  };

  // Sorting functions
  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const handleTopPerformersSort = (key) => {
    let direction = 'asc';
    if (topPerformersSortConfig.key === key && topPerformersSortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setTopPerformersSortConfig({ key, direction });
  };

  const getSortedTopPerformers = () => {
    if (!reportData || !reportData.topContent) return [];
    
    let data = [...reportData.topContent];
    
    if (topPerformersSortConfig.key) {
      data.sort((a, b) => {
        let aValue = a[topPerformersSortConfig.key];
        let bValue = b[topPerformersSortConfig.key];
        
        if (typeof aValue === 'number' && typeof bValue === 'number') {
          return topPerformersSortConfig.direction === 'asc' ? aValue - bValue : bValue - aValue;
        }
        
        if (typeof aValue === 'string' && typeof bValue === 'string') {
          return topPerformersSortConfig.direction === 'asc' 
            ? aValue.localeCompare(bValue) 
            : bValue.localeCompare(aValue);
        }
        
        return 0;
      });
    }
    
    return data;
  };

  const getVisualData = () => {
    if (!reportData || !reportData.adTypes) return [];
    
    return reportData.adTypes.map(type => ({
      name: type.name,
      roas: type.roas,
      spend: type.spend,
      count: type.count
    }));
  };

  const getColorForImpact = (impact) => {
    if (impact > 20) return 'text-green-600';
    if (impact > 0) return 'text-blue-600';
    if (impact > -20) return 'text-yellow-600';
    return 'text-red-600';
  };

  if (!reportData) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600 mx-auto mb-4"></div>
          <p className="text-gray-600 text-lg">Loading Report...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col bg-gray-50 p-6 min-h-screen">
      {/* Header */}
      <div className="mb-6">
        <div className="flex justify-between items-center">
          <div className="text-left">
            <h1 className="text-3xl font-bold text-gray-800 flex items-center">
              <Sparkles className="h-8 w-8 text-purple-400 mr-3" />
              Creative Performance Report - {isShared ? accountName : 'Your Account'}
            </h1>
            <p className="text-gray-600">
              {isShared ? (
                <>
                  Date Range: {dateRange} | Analyzed Metric: ROAS
                  <br />
                  <span className="text-sm text-gray-500">
                    Shared on {sharedAt ? new Date(sharedAt).toLocaleDateString() : 'Unknown'} | 
                    Never expires | 
                    Viewed {accessCount} times
                  </span>
                </>
              ) : (
                `Last Updated: ${dashboardInfo?.lastUpdated || 'Unknown'} | Analyzed Metric: ROAS`
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Report Content */}
      <div className="space-y-6">
        {/* Top KPIs */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-lg shadow">
            <p className="text-gray-500 text-sm">Total Spend</p>
            <p className="text-2xl font-bold text-blue-700">{formatDollar(dashboardInfo?.totalSpend || 0)}</p>
          </div>
          <div className="bg-white p-4 rounded-lg shadow">
            <p className="text-gray-500 text-sm">Total Revenue</p>
            <p className="text-2xl font-bold text-green-700">{formatDollar(dashboardInfo?.totalRevenue || 0)}</p>
          </div>
          <div className="bg-white p-4 rounded-lg shadow">
            <p className="text-gray-500 text-sm">Average ROAS</p>
            <p className="text-2xl font-bold text-purple-700">{dashboardInfo?.avgROAS?.toFixed(2) || '0.00'}</p>
          </div>
          <div className="bg-white p-4 rounded-lg shadow">
            <p className="text-gray-500 text-sm">Total Ads</p>
            <p className="text-2xl font-bold text-orange-700">{dashboardInfo?.totalAds || 0}</p>
          </div>
        </div>

        {/* Tabs */}
        <div className="bg-white rounded-lg shadow">
          <div className="border-b border-gray-200">
            <nav className="flex space-x-8 px-6">
              {['overview', 'performance', 'insights'].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`py-4 px-1 border-b-2 font-medium text-sm capitalize ${
                    activeTab === tab
                      ? 'border-purple-500 text-purple-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </nav>
          </div>

          <div className="p-6">
            {/* Overview Tab */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* Visual Performance */}
                <div>
                  <h3 className="text-lg font-semibold mb-4 text-gray-800">Visual Performance by Ad Type</h3>
                  <div className="bg-gray-50 p-4 rounded-lg">
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={getVisualData()}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis 
                          dataKey="name" 
                          tick={{ fontSize: 10 }}
                          angle={getVisualData()?.some(item => item.name && item.name.toString().length > 8) ? -45 : 0}
                          textAnchor={getVisualData()?.some(item => item.name && item.name.toString().length > 8) ? "end" : "middle"}
                          height={getVisualData()?.some(item => item.name && item.name.toString().length > 8) ? 80 : 60}
                          interval={0}
                        />
                        <YAxis />
                        <Tooltip formatter={(value) => [formatDollar(value), 'Value']} />
                        <Bar dataKey="roas" fill="#8b5cf6" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Top Performers */}
                <div>
                  <h3 className="text-lg font-semibold mb-4 text-gray-800">Top Performing Content</h3>
                  <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                    <table className="min-w-full divide-y divide-gray-200">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Content
                          </th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            ROAS
                          </th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Spend
                          </th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Revenue
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {getSortedTopPerformers().slice(0, 10).map((item, index) => (
                          <tr key={index} className="hover:bg-gray-50">
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {item.name || `Content ${index + 1}`}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {item.roas?.toFixed(2) || 'N/A'}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {formatDollar(item.spend || 0)}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {formatDollar(item.revenue || 0)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Top Ads Comparison Chart */}
                {getSortedTopPerformers().length > 0 && (
                  <ComparisonChart
                    title="Top Ads Comparison"
                    data={getSortedTopPerformers().slice(0, 10).map(item => ({
                      name: (item.name || 'Unknown').substring(0, 30), // Truncate long names
                      spend: parseFloat(item.spend || 0),
                      roas: parseFloat(item.roas || 0)
                    }))}
                    xAxisKey="name"
                    metrics={[
                      { key: 'spend', label: 'Spend', color: '#8b5cf6', format: 'currency', yAxisId: 'left' },
                      { key: 'roas', label: 'ROAS', color: '#ec4899', format: 'number', yAxisId: 'right' }
                    ]}
                    height={400}
                    maxItems={10}
                  />
                )}
              </div>
            )}

            {/* Performance Tab */}
            {activeTab === 'performance' && (
              <div className="space-y-6">
                {/* Ad Types Comparison Chart */}
                {reportData.adTypes && reportData.adTypes.length > 0 && (
                  <ComparisonChart
                    title="Ad Types Comparison"
                    data={reportData.adTypes.map(type => ({
                      name: type.name || 'Unknown',
                      spend: parseFloat(type.spend || 0),
                      roas: parseFloat(type.roas || 0),
                      ctr: parseFloat(type.ctr || 0),
                      revenue: parseFloat(type.revenue || 0)
                    }))}
                    xAxisKey="name"
                    metrics={[
                      { key: 'spend', label: 'Spend', color: '#8b5cf6', format: 'currency', yAxisId: 'left' },
                      { key: 'roas', label: 'ROAS', color: '#ec4899', format: 'number', yAxisId: 'right' }
                    ]}
                    height={400}
                    maxItems={15}
                  />
                )}

                {/* Ad Types Performance */}
                <div>
                  <h3 className="text-lg font-semibold mb-4 text-gray-800">Ad Types Performance</h3>
                  <div className="space-y-4">
                    {reportData.adTypes?.map((adType, index) => (
                      <div key={index} className="bg-gray-50 p-4 rounded-lg">
                        <div className="flex justify-between items-start mb-3">
                          <h4 className="font-medium text-gray-800">{adType.name}</h4>
                          <div className="text-right">
                            <p className="text-lg font-semibold text-purple-600">{adType.roas?.toFixed(2)}x ROAS</p>
                            <p className="text-sm text-gray-600">{formatDollar(adType.spend)} spent</p>
                          </div>
                        </div>
                        
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                          <div className="text-center">
                            <p className="text-2xl font-bold text-blue-600">{adType.count}</p>
                            <p className="text-xs text-gray-500">Ads</p>
                          </div>
                          <div className="text-center">
                            <p className="text-2xl font-bold text-green-600">{adType.impressions?.toLocaleString()}</p>
                            <p className="text-xs text-gray-500">Impressions</p>
                          </div>
                          <div className="text-center">
                            <p className="text-2xl font-bold text-purple-600">{adType.ctr?.toFixed(2)}%</p>
                            <p className="text-xs text-gray-500">CTR</p>
                          </div>
                          <div className="text-center">
                            <p className="text-2xl font-bold text-orange-600">{formatDollar(adType.revenue)}</p>
                            <p className="text-xs text-gray-500">Revenue</p>
                          </div>
                        </div>

                        {/* Media Assets */}
                        {adType.assetUrls && adType.assetUrls.length > 0 && (
                          <div>
                            <h5 className="font-medium text-gray-700 mb-2">Media Assets:</h5>
                            <div className="flex flex-wrap gap-2">
                              {adType.assetUrls.slice(0, 8).map((url, assetIndex) => {
                                const isVideo = adType.mediaTypes?.[assetIndex] === 'Video' || url.includes('.mp4') || url.includes('.mov');
                                return (
                                  <MediaPreview
                                    key={assetIndex}
                                    url={url}
                                    title={`${adType.name} asset ${assetIndex + 1}`}
                                    isVideo={isVideo}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Descriptions */}
                        {adType.descriptions && adType.descriptions.length > 0 && (
                          <div className="mt-4">
                            <h5 className="font-medium text-gray-700 mb-2">Content Descriptions:</h5>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {adType.descriptions.slice(0, 6).map((desc, descIndex) => (
                                <div key={descIndex} className="text-sm text-gray-600 bg-white p-2 rounded border">
                                  {desc}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Insights Tab */}
            {activeTab === 'insights' && (
              <div className="space-y-6">
                {/* AI Insights */}
                {aiInsights && (
                  <div>
                    <h3 className="text-lg font-semibold mb-4 flex items-center text-purple-800">
                      <Sparkles className="h-5 w-5 text-purple-600 mr-2" />
                      Strategic Recommendations
                    </h3>
                    <div className="bg-white p-4 rounded-lg shadow-sm">
                      {isGeneratingInsights ? (
                        <div className="flex items-center justify-center py-8">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500 mr-3"></div>
                          <span className="text-gray-600 text-lg">Generating strategic recommendations...</span>
                        </div>
                      ) : (
                        <div className="whitespace-pre-line text-gray-700 leading-relaxed">
                          {aiInsights.keyRecommendations || 'Preparing strategic recommendations to optimize your campaigns...'}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Media Modal */}
      {fullscreenMedia && (
        <div className="fixed inset-0 bg-black bg-opacity-90 z-50 flex items-center justify-center p-4">
          <div className="relative w-full h-full flex items-center justify-center overflow-auto">
            <div className="relative max-w-[90vw] max-h-[90vh] flex items-center justify-center">
              {fullscreenMedia.type === 'video' ? (
                <video
                  src={fullscreenMedia.url}
                  controls
                  autoPlay
                  className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                  style={{ maxWidth: '90vw', maxHeight: '90vh' }}
                  onError={(e) => {
                    console.error('Video failed to load in modal:', fullscreenMedia.url);
                    e.target.style.display = 'none';
                  }}
                />
              ) : (
                <img
                  src={fullscreenMedia.url}
                  alt={fullscreenMedia.title}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                  style={{ maxWidth: '90vw', maxHeight: '90vh' }}
                  onError={(e) => {
                    console.error('Image failed to load in modal:', fullscreenMedia.url);
                    e.target.style.display = 'none';
                  }}
                />
              )}
              <button
                onClick={() => setFullscreenMedia(null)}
                className="absolute top-4 right-4 p-3 bg-black bg-opacity-70 text-white rounded-full hover:bg-opacity-90 transition-all z-10"
              >
                <X className="h-6 w-6" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReportRenderer;

import React, { useState, useEffect } from 'react';
import { FlaskConical, Target, TrendingUp, BarChart3, CheckCircle, XCircle, AlertTriangle } from 'lucide-react';

const TestingExperiments = ({ dashboardData, filters, onFilterChange }) => {
  const [selectedTest, setSelectedTest] = useState('all');
  const [selectedMetric, setSelectedMetric] = useState('roas');
  const [viewMode, setViewMode] = useState('overview'); // 'overview', 'details', 'results'

  const metrics = [
    { key: 'ctr', label: 'CTR', icon: '📊', format: 'percentage' },
    { key: 'cvr', label: 'CVR', icon: '📉', format: 'percentage' },
    { key: 'roas', label: 'ROAS', icon: '🚀', format: 'multiplier' },
    { key: 'cpa', label: 'CPA', icon: '💸', format: 'currency' },
    { key: 'conversions', label: 'Conversions', icon: '🎯', format: 'number' }
  ];

  // Mock data for demonstration - in real app this would come from API
  const mockTests = [
    {
      id: 'test_1',
      name: 'Creative Format Test',
      hypothesis: 'Video ads will outperform static images for our target audience',
      status: 'completed',
      startDate: '2024-01-15',
      endDate: '2024-02-15',
      sampleSize: 50000,
      confidence: 95,
      control: {
        name: 'Static Image',
        ctr: 0.018, cvr: 0.065, roas: 2.8, cpa: 16.50, conversions: 325
      },
      variation: {
        name: 'Video Ad',
        ctr: 0.025, cvr: 0.078, roas: 3.4, cpa: 14.20, conversions: 390
      },
      winner: 'variation',
      significance: 'high',
      notes: 'Video ads showed 39% improvement in ROAS with 95% confidence. Recommend scaling video format.'
    },
    {
      id: 'test_2',
      name: 'CTA Button Test',
      hypothesis: 'Action-oriented CTAs will drive higher conversion rates',
      status: 'running',
      startDate: '2024-02-20',
      endDate: '2024-03-20',
      sampleSize: 25000,
      confidence: 0,
      control: {
        name: 'Learn More',
        ctr: 0.020, cvr: 0.068, roas: 3.0, cpa: 15.80, conversions: 170
      },
      variation: {
        name: 'Shop Now',
        ctr: 0.022, cvr: 0.072, roas: 3.2, cpa: 15.20, conversions: 180
      },
      winner: null,
      significance: 'insufficient',
      notes: 'Test is still running. Current results show slight improvement but need more data for statistical significance.'
    },
    {
      id: 'test_3',
      name: 'Audience Targeting Test',
      hypothesis: 'Lookalike audiences will outperform interest-based targeting',
      status: 'completed',
      startDate: '2024-01-01',
      endDate: '2024-01-31',
      sampleSize: 75000,
      confidence: 90,
      control: {
        name: 'Interest-Based',
        ctr: 0.016, cvr: 0.055, roas: 2.5, cpa: 18.50, conversions: 412
      },
      variation: {
        name: 'Lookalike 1%',
        ctr: 0.019, cvr: 0.062, roas: 2.8, cpa: 17.20, conversions: 465
      },
      winner: 'variation',
      significance: 'medium',
      notes: 'Lookalike audience showed 12% improvement in ROAS with 90% confidence. Consider expanding lookalike testing.'
    },
    {
      id: 'test_4',
      name: 'Ad Copy Test',
      hypothesis: 'Benefit-focused copy will outperform feature-focused copy',
      status: 'planned',
      startDate: '2024-03-01',
      endDate: '2024-04-01',
      sampleSize: 0,
      confidence: 0,
      control: {
        name: 'Feature-Focused',
        ctr: 0, cvr: 0, roas: 0, cpa: 0, conversions: 0
      },
      variation: {
        name: 'Benefit-Focused',
        ctr: 0, cvr: 0, roas: 0, cpa: 0, conversions: 0
      },
      winner: null,
      significance: 'not_started',
      notes: 'Test planned for Q1 2024. Will test emotional vs. rational messaging approaches.'
    }
  ];

  const formatValue = (value, format) => {
    switch (format) {
      case 'percentage':
        return `${(value * 100).toFixed(2)}%`;
      case 'currency':
        return `$${value.toFixed(2)}`;
      case 'multiplier':
        return `${value.toFixed(2)}x`;
      case 'number':
        return value.toLocaleString();
      default:
        return value.toFixed(2);
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="h-5 w-5 text-green-400" />;
      case 'running':
        return <TrendingUp className="h-5 w-5 text-blue-400" />;
      case 'planned':
        return <AlertTriangle className="h-5 w-5 text-yellow-400" />;
      default:
        return <AlertTriangle className="h-5 w-5 text-slate-400" />;
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'completed':
        return 'bg-green-600/20 border-green-600/40 text-green-300';
      case 'running':
        return 'bg-blue-600/20 border-blue-600/40 text-blue-300';
      case 'planned':
        return 'bg-yellow-600/20 border-yellow-600/40 text-yellow-300';
      default:
        return 'bg-slate-600/20 border-slate-600/40 text-slate-300';
    }
  };

  const getSignificanceColor = (significance) => {
    switch (significance) {
      case 'high':
        return 'bg-green-600/50 text-green-200';
      case 'medium':
        return 'bg-yellow-600/50 text-yellow-200';
      case 'low':
        return 'bg-red-600/50 text-red-200';
      case 'insufficient':
        return 'bg-slate-600/50 text-slate-200';
      default:
        return 'bg-slate-600/50 text-slate-200';
    }
  };

  const calculateImprovement = (control, variation, metric) => {
    if (control[metric] === 0) return 0;
    return ((variation[metric] - control[metric]) / control[metric]) * 100;
  };

  const renderTestOverview = () => {
    const completedTests = mockTests.filter(test => test.status === 'completed');
    const runningTests = mockTests.filter(test => test.status === 'running');
    const plannedTests = mockTests.filter(test => test.status === 'planned');

    const totalTests = mockTests.length;
    const successfulTests = completedTests.filter(test => test.winner === 'variation').length;
    const successRate = totalTests > 0 ? (successfulTests / totalTests) * 100 : 0;

    return (
      <div className="space-y-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-4 gap-4">
          <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
            <div className="text-2xl font-bold text-white">{totalTests}</div>
            <div className="text-sm text-slate-400">Total Tests</div>
          </div>
          <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
            <div className="text-2xl font-bold text-green-400">{completedTests.length}</div>
            <div className="text-sm text-slate-400">Completed</div>
          </div>
          <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
            <div className="text-2xl font-bold text-blue-400">{runningTests.length}</div>
            <div className="text-sm text-slate-400">Running</div>
          </div>
          <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
            <div className="text-2xl font-bold text-purple-400">{successRate.toFixed(1)}%</div>
            <div className="text-sm text-slate-400">Success Rate</div>
          </div>
        </div>

        {/* Test List */}
        <div className="space-y-4">
          {mockTests.map((test) => (
            <div key={test.id} className={`p-4 rounded-lg border ${getStatusColor(test.status)}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center space-x-3">
                  {getStatusIcon(test.status)}
                  <h4 className="text-lg font-semibold">{test.name}</h4>
                  <span className={`px-2 py-1 text-xs rounded-full ${getSignificanceColor(test.significance)}`}>
                    {test.significance === 'high' ? 'High Sig' : 
                     test.significance === 'medium' ? 'Medium Sig' : 
                     test.significance === 'low' ? 'Low Sig' : 
                     test.significance === 'insufficient' ? 'Insufficient' : 'Not Started'}
                  </span>
                </div>
                <div className="text-sm text-slate-400">
                  {test.startDate} - {test.endDate}
                </div>
              </div>
              
              <p className="text-slate-300 mb-3">{test.hypothesis}</p>
              
              <div className="grid grid-cols-3 gap-4 text-sm">
                <div>
                  <span className="text-slate-400">Sample Size:</span>
                  <span className="ml-2 text-white">{test.sampleSize.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-slate-400">Confidence:</span>
                  <span className="ml-2 text-white">{test.confidence}%</span>
                </div>
                <div>
                  <span className="text-slate-400">Winner:</span>
                  <span className="ml-2 text-white">
                    {test.winner === 'variation' ? 'Variation' : 
                     test.winner === 'control' ? 'Control' : 'TBD'}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderTestDetails = () => {
    const selectedTestData = mockTests.find(test => test.id === selectedTest);
    if (!selectedTestData || selectedTest === 'all') {
      return <div className="text-center text-slate-400">Select a specific test to view details</div>;
    }

    const improvement = calculateImprovement(selectedTestData.control, selectedTestData.variation, selectedMetric);
    const metricData = metrics.find(m => m.key === selectedMetric);

    return (
      <div className="space-y-6">
        {/* Test Header */}
        <div className="bg-slate-800/50 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xl font-bold text-white">{selectedTestData.name}</h3>
            <div className="flex items-center space-x-2">
              {getStatusIcon(selectedTestData.status)}
              <span className={`px-3 py-1 rounded-full text-sm ${getStatusColor(selectedTestData.status)}`}>
                {selectedTestData.status.charAt(0).toUpperCase() + selectedTestData.status.slice(1)}
              </span>
            </div>
          </div>
          
          <p className="text-slate-300 mb-4">{selectedTestData.hypothesis}</p>
          
          <div className="grid grid-cols-4 gap-4 text-sm">
            <div>
              <span className="text-slate-400">Start Date:</span>
              <div className="text-white">{selectedTestData.startDate}</div>
            </div>
            <div>
              <span className="text-slate-400">End Date:</span>
              <div className="text-white">{selectedTestData.endDate}</div>
            </div>
            <div>
              <span className="text-slate-400">Sample Size:</span>
              <div className="text-white">{selectedTestData.sampleSize.toLocaleString()}</div>
            </div>
            <div>
              <span className="text-slate-400">Confidence:</span>
              <div className="text-white">{selectedTestData.confidence}%</div>
            </div>
          </div>
        </div>

        {/* Performance Comparison */}
        <div className="bg-slate-800/30 rounded-lg p-6">
          <h4 className="text-lg font-semibold text-white mb-4">Performance Comparison</h4>
          
          <div className="grid grid-cols-3 gap-6">
            {/* Control */}
            <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
              <h5 className="text-lg font-semibold text-slate-300 mb-3">Control</h5>
              <div className="text-2xl font-bold text-blue-400 mb-2">
                {selectedTestData.control.name}
              </div>
              <div className="text-3xl font-bold text-white mb-4">
                {formatValue(selectedTestData.control[selectedMetric], metricData.format)}
              </div>
              <div className="text-sm text-slate-400">Baseline</div>
            </div>

            {/* Improvement */}
            <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
              <h5 className="text-lg font-semibold text-slate-300 mb-3">Improvement</h5>
              <div className={`text-4xl font-bold mb-2 ${
                improvement > 0 ? 'text-green-400' : improvement < 0 ? 'text-red-400' : 'text-slate-400'
              }`}>
                {improvement > 0 ? '+' : ''}{improvement.toFixed(1)}%
              </div>
              <div className="text-sm text-slate-400">
                {improvement > 0 ? 'Better' : improvement < 0 ? 'Worse' : 'No Change'}
              </div>
            </div>

            {/* Variation */}
            <div className="text-center p-4 bg-slate-800/50 rounded-lg border border-slate-700">
              <h5 className="text-lg font-semibold text-slate-300 mb-3">Variation</h5>
              <div className="text-2xl font-bold text-purple-400 mb-2">
                {selectedTestData.variation.name}
              </div>
              <div className="text-3xl font-bold text-white mb-4">
                {formatValue(selectedTestData.variation[selectedMetric], metricData.format)}
              </div>
              <div className="text-sm text-slate-400">Test Group</div>
            </div>
          </div>
        </div>

        {/* Detailed Metrics */}
        <div className="bg-slate-800/30 rounded-lg p-6">
          <h4 className="text-lg font-semibold text-white mb-4">All Metrics Comparison</h4>
          
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700">
                  <th className="text-left p-3 text-slate-300 font-medium">Metric</th>
                  <th className="text-center p-3 text-slate-300 font-medium">Control</th>
                  <th className="text-center p-3 text-slate-300 font-medium">Variation</th>
                  <th className="text-center p-3 text-slate-300 font-medium">Improvement</th>
                  <th className="text-center p-3 text-slate-300 font-medium">Winner</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((metric) => {
                  const controlValue = selectedTestData.control[metric.key];
                  const variationValue = selectedTestData.variation[metric.key];
                  const metricImprovement = calculateImprovement(controlValue, variationValue, metric.key);
                  const isWinner = metricImprovement > 0 ? 'Variation' : 'Control';
                  
                  return (
                    <tr key={metric.key} className="border-b border-slate-800 hover:bg-slate-800/30">
                      <td className="p-3 text-slate-300 font-medium">
                        <div className="flex items-center space-x-2">
                          <span className="text-lg">{metric.icon}</span>
                          <span>{metric.label}</span>
                        </div>
                      </td>
                      <td className="text-center p-3 text-blue-300">
                        {formatValue(controlValue, metric.format)}
                      </td>
                      <td className="text-center p-3 text-purple-300">
                        {formatValue(variationValue, metric.format)}
                      </td>
                      <td className={`text-center p-3 font-medium ${
                        metricImprovement > 0 ? 'text-green-400' : metricImprovement < 0 ? 'text-red-400' : 'text-slate-400'
                      }`}>
                        {metricImprovement > 0 ? '+' : ''}{metricImprovement.toFixed(1)}%
                      </td>
                      <td className="text-center p-3">
                        <span className={`px-2 py-1 text-xs rounded-full ${
                          isWinner === 'Variation' ? 'bg-green-600/50 text-green-200' : 'bg-blue-600/50 text-blue-200'
                        }`}>
                          {isWinner}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Notes and Recommendations */}
        <div className="bg-slate-800/30 rounded-lg p-6">
          <h4 className="text-lg font-semibold text-white mb-4">Notes & Recommendations</h4>
          <div className="text-slate-300">
            {selectedTestData.notes}
          </div>
        </div>
      </div>
    );
  };

  const renderTestResults = () => {
    const completedTests = mockTests.filter(test => test.status === 'completed');
    
    return (
      <div className="space-y-6">
        {/* Results Summary */}
        <div className="bg-slate-800/30 rounded-lg p-6">
          <h4 className="text-lg font-semibold text-white mb-4">Test Results Summary</h4>
          
          <div className="grid grid-cols-2 gap-6">
            <div>
              <h5 className="text-md font-semibold text-slate-300 mb-3">Winners by Metric</h5>
              <div className="space-y-2">
                {metrics.map((metric) => {
                  const controlWins = completedTests.filter(test => {
                    const improvement = calculateImprovement(test.control, test.variation, metric.key);
                    return improvement <= 0;
                  }).length;
                  const variationWins = completedTests.length - controlWins;
                  
                  return (
                    <div key={metric.key} className="flex items-center justify-between text-sm">
                      <span className="text-slate-400">{metric.label}</span>
                      <div className="flex items-center space-x-2">
                        <span className="text-blue-400">{controlWins} Control</span>
                        <span className="text-purple-400">{variationWins} Variation</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            
            <div>
              <h5 className="text-md font-semibold text-slate-300 mb-3">Statistical Significance</h5>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">High Significance</span>
                  <span className="text-green-400">
                    {completedTests.filter(t => t.significance === 'high').length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">Medium Significance</span>
                  <span className="text-yellow-400">
                    {completedTests.filter(t => t.significance === 'medium').length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">Low Significance</span>
                  <span className="text-red-400">
                    {completedTests.filter(t => t.significance === 'low').length}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Individual Test Results */}
        <div className="space-y-4">
          {completedTests.map((test) => (
            <div key={test.id} className="bg-slate-800/30 rounded-lg p-4">
              <div className="flex items-center justify-between mb-3">
                <h5 className="text-lg font-semibold text-white">{test.name}</h5>
                <div className="flex items-center space-x-2">
                  <span className={`px-2 py-1 text-xs rounded-full ${getSignificanceColor(test.significance)}`}>
                    {test.significance === 'high' ? 'High Sig' : 
                     test.significance === 'medium' ? 'Medium Sig' : 'Low Sig'}
                  </span>
                  <span className={`px-2 py-1 text-xs rounded-full ${
                    test.winner === 'variation' ? 'bg-green-600/50 text-green-200' : 'bg-blue-600/50 text-blue-200'
                  }`}>
                    {test.winner === 'variation' ? 'Variation Won' : 'Control Won'}
                  </span>
                </div>
              </div>
              
              <div className="grid grid-cols-3 gap-4 text-sm">
                <div>
                  <span className="text-slate-400">Sample Size:</span>
                  <span className="ml-2 text-white">{test.sampleSize.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-slate-400">Confidence:</span>
                  <span className="ml-2 text-white">{test.confidence}%</span>
                </div>
                <div>
                  <span className="text-slate-400">ROAS Improvement:</span>
                  <span className={`ml-2 ${
                    calculateImprovement(test.control, test.variation, 'roas') > 0 ? 'text-green-400' : 'text-red-400'
                  }`}>
                    {calculateImprovement(test.control, test.variation, 'roas').toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-white">Testing & Experiments</h2>
        <p className="text-slate-400">Track results of creative A/B tests and multivariate tests</p>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-3 gap-4">
        {/* Test Selection */}
        <div className="bg-slate-800/30 rounded-lg p-4">
          <h4 className="text-sm font-medium text-slate-300 mb-3">Select Test</h4>
          <div className="space-y-2">
            <button
              onClick={() => setSelectedTest('all')}
              className={`w-full p-2 rounded-lg border transition-all ${
                selectedTest === 'all'
                  ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                  : 'border-slate-600 hover:border-slate-500 text-slate-400 hover:text-slate-300'
              }`}
            >
              All Tests
            </button>
            {mockTests.map((test) => (
              <button
                key={test.id}
                onClick={() => setSelectedTest(test.id)}
                className={`w-full p-2 rounded-lg border transition-all ${
                  selectedTest === test.id
                    ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                    : 'border-slate-600 hover:border-slate-500 text-slate-400 hover:text-slate-300'
                }`}
              >
                <div className="text-left">
                  <div className="text-sm font-medium">{test.name}</div>
                  <div className="text-xs text-slate-400 capitalize">{test.status}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Metric Selection */}
        <div className="bg-slate-800/30 rounded-lg p-4">
          <h4 className="text-sm font-medium text-slate-300 mb-3">Primary Metric</h4>
          <div className="space-y-2">
            {metrics.map((metric) => (
              <button
                key={metric.key}
                onClick={() => setSelectedMetric(metric.key)}
                className={`w-full p-2 rounded-lg border transition-all ${
                  selectedMetric === metric.key
                    ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                    : 'border-slate-600 hover:border-slate-500 text-slate-400 hover:text-slate-300'
                }`}
              >
                <div className="flex items-center space-x-2">
                  <span className="text-lg">{metric.icon}</span>
                  <span className="text-sm font-medium">{metric.label}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* View Mode Selection */}
        <div className="bg-slate-800/30 rounded-lg p-4">
          <h4 className="text-sm font-medium text-slate-300 mb-3">View Mode</h4>
          <div className="space-y-2">
            <button
              onClick={() => setViewMode('overview')}
              className={`w-full p-2 rounded-lg border transition-all ${
                viewMode === 'overview'
                  ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                  : 'border-slate-600 hover:border-slate-500 text-slate-400 hover:text-slate-300'
              }`}
            >
              <div className="flex items-center space-x-2">
                <BarChart3 className="h-4 w-4" />
                <span className="text-sm font-medium">Overview</span>
              </div>
            </button>
            <button
              onClick={() => setViewMode('details')}
              className={`w-full p-2 rounded-lg border transition-all ${
                viewMode === 'details'
                  ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                  : 'border-slate-600 hover:border-slate-500 text-slate-400 hover:text-slate-300'
              }`}
            >
              <div className="flex items-center space-x-2">
                <Target className="h-4 w-4" />
                <span className="text-sm font-medium">Test Details</span>
              </div>
            </button>
            <button
              onClick={() => setViewMode('results')}
              className={`w-full p-2 rounded-lg border transition-all ${
                viewMode === 'results'
                  ? 'border-purple-500 bg-purple-500/10 text-purple-300'
                  : 'border-slate-600 hover:border-slate-500 text-slate-400 hover:text-slate-300'
              }`}
            >
              <div className="flex items-center space-x-2">
                <TrendingUp className="h-4 w-4" />
                <span className="text-sm font-medium">Results</span>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="bg-slate-800/30 rounded-lg p-6">
        {viewMode === 'overview' && renderTestOverview()}
        {viewMode === 'details' && renderTestDetails()}
        {viewMode === 'results' && renderTestResults()}
      </div>

      {/* Insights */}
      <div className="bg-slate-800/30 rounded-lg p-6">
        <h4 className="text-lg font-semibold text-white mb-4">Key Insights</h4>
        <div className="space-y-3 text-sm text-slate-300">
          <div className="flex items-start space-x-2">
            <span className="text-green-400 mt-1">•</span>
            <span>
              <strong>Video ads consistently outperform static images</strong> across multiple tests
            </span>
          </div>
          <div className="flex items-start space-x-2">
            <span className="text-blue-400 mt-1">•</span>
            <span>
              <strong>Lookalike audiences show promise</strong> but need more testing for statistical significance
            </span>
          </div>
          <div className="flex items-start space-x-2">
            <span className="text-purple-400 mt-1">•</span>
            <span>
              Consider <strong>expanding sample sizes</strong> for tests with medium significance to achieve higher confidence
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TestingExperiments;

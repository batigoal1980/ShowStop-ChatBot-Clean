import React from 'react';

const DashboardTabs = ({ activeTab, onTabChange }) => {
  const tabs = [
    { id: 'top-performing', label: 'Top Performing', description: 'Best performing ads with assets', icon: '🏆', disabled: false },
    { id: 'ad-type-analysis', label: 'Ad Type Analysis', description: 'Performance by ad format and type', icon: '📈', disabled: false },
    { id: 'copy-theme-analysis', label: 'Hook Analysis', description: 'AI-powered hook pattern analysis', icon: '🎯', disabled: false },
    { id: 'creative-attributes', label: 'Creative Analysis', description: 'Feature correlation analysis', icon: '🔍', disabled: false },
    { id: 'creative-breakdown', label: 'Product Breakdown', description: 'Compare performance across products', icon: '📦', disabled: false },
    { id: 'audience-creative', label: 'Audience × Creative', description: 'Audience response analysis', icon: '👥', disabled: true },
    { id: 'platform-placement', label: 'Platform & Placement', description: 'Channel optimization', icon: '🌐', disabled: true }
  ];

  return (
    <div className="flex items-center space-x-2">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => !tab.disabled && onTabChange(tab.id)}
          disabled={tab.disabled}
          className={`flex items-center space-x-2 px-3 py-2 rounded-lg border transition-all text-sm ${
            tab.disabled
              ? 'border-gray-300 bg-gray-100 text-gray-500 cursor-not-allowed opacity-50'
              : activeTab === tab.id
              ? 'border-blue-500 bg-blue-50 text-blue-700'
              : 'border-gray-300 hover:border-gray-400 text-gray-600 hover:text-gray-800 hover:bg-gray-50'
          }`}
          title={tab.disabled ? `${tab.description} (Coming Soon)` : tab.description}
        >
          <span className="text-base">{tab.icon}</span>
          <span className="font-medium">{tab.label}</span>
        </button>
      ))}
    </div>
  );
};

export default DashboardTabs;
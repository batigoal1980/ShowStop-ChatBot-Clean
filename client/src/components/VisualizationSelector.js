import React from 'react';
import { Table, BarChart3, TrendingUp, PieChart as PieChartIcon, AreaChart } from 'lucide-react';

const VisualizationSelector = ({ currentType, onTypeChange, availableTypes = ['table', 'bar', 'line', 'area', 'pie'] }) => {
  const visualizationOptions = [
    { type: 'table', label: 'Table', icon: Table, description: 'Data table view' },
    { type: 'bar', label: 'Bar Chart', icon: BarChart3, description: 'Compare values' },
    { type: 'line', label: 'Line Chart', icon: TrendingUp, description: 'Show trends over time' },
    { type: 'area', label: 'Area Chart', icon: AreaChart, description: 'Show volume over time' },
    { type: 'pie', label: 'Pie Chart', icon: PieChartIcon, description: 'Show proportions' }
  ];

  const filteredOptions = visualizationOptions.filter(option => 
    availableTypes.includes(option.type)
  );

  return (
    <div className="flex items-center space-x-2 p-2 bg-slate-800/30 rounded-lg border border-slate-700/30">
      <span className="text-xs text-slate-400 font-medium">Visualization:</span>
      <div className="flex items-center space-x-1">
        {filteredOptions.map((option) => {
          const Icon = option.icon;
          return (
            <button
              key={option.type}
              onClick={() => onTypeChange(option.type)}
              className={`p-2 rounded-md transition-all duration-200 group relative ${
                currentType === option.type
                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                  : 'text-slate-400 hover:text-slate-300 hover:bg-slate-700/50'
              }`}
              title={option.description}
            >
              <Icon className="h-4 w-4" />
              
              {/* Tooltip */}
              <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 bg-slate-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-10">
                {option.description}
                <div className="absolute top-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-slate-900"></div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default VisualizationSelector;

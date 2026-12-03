import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { ArrowLeft, Loader2 } from 'lucide-react';

const formatNumber = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n ?? 0);
};

export default function BrandTopVideos() {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const [brandId, setBrandId] = useState(null);
  const [brandName, setBrandName] = useState('');
  const [latestTop10, setLatestTop10] = useState([]);
  const [dailyTotals, setDailyTotals] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.email?.toLowerCase() !== 'info@showstop.ai') {
      navigate('/trend-spotter');
      return;
    }
    fetch('/api/brand-impressions/brands', { credentials: 'include' })
      .then((r) => r.json())
      .then((json) => {
        if (!json.success || !json.brands?.length) return;
        const example brand = json.brands.find((b) => b.name && b.name.toLowerCase().includes('example brand'));
        const bid = example brand ? example brand.id : json.brands[0].id;
        setBrandId(bid);
        setBrandName((example brand || json.brands[0]).name);
      })
      .catch(() => {});
  }, [user, navigate]);

  useEffect(() => {
    if (!brandId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetch(`/api/brand-impressions/top-videos?brandId=${brandId}`, { credentials: 'include' })
      .then((r) => r.json())
      .then((json) => {
        if (json.success) {
          setLatestTop10(json.latestTop10 || []);
          setDailyTotals(json.dailyTotals || []);
        }
      })
      .finally(() => setLoading(false));
  }, [brandId]);

  const base = isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200';
  const text = isDark ? 'text-white' : 'text-gray-900';
  const muted = isDark ? 'text-zinc-400' : 'text-gray-600';

  if (user?.email?.toLowerCase() !== 'info@showstop.ai') {
    return null;
  }

  const maxTotal = Math.max(...dailyTotals.map((d) => d.totalViews), 1);
  const chartHeight = 200;
  const padding = { top: 8, right: 8, bottom: 24, left: 48 };
  const innerW = 400 - padding.left - padding.right;
  const innerH = chartHeight - padding.top - padding.bottom;

  return (
    <div className={`min-h-screen ${isDark ? 'bg-zinc-950' : 'bg-gray-50'}`}>
      <div className="max-w-4xl mx-auto px-4 py-6">
        <Link
          to="/brand-impressions"
          className={`inline-flex items-center gap-2 text-sm mb-6 ${isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-600 hover:text-gray-900'}`}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Brand Impressions
        </Link>
        <h1 className={`text-2xl font-bold mb-1 ${text}`}>Daily top 10 video impressions</h1>
        <p className={`text-sm mb-6 ${muted}`}>
          {brandName || 'Example Brand'} — TikTok latest 10 videos tracked daily at midnight PST.
        </p>

        {loading ? (
          <div className="flex items-center gap-2 text-zinc-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading…
          </div>
        ) : (
          <>
            <div className={`${base} rounded-2xl border p-6 mb-6`}>
              <h2 className={`text-lg font-semibold mb-4 ${text}`}>Latest top 10 (by play count)</h2>
              {latestTop10.length === 0 ? (
                <p className={muted}>No data yet. Run the midnight PST cron to populate.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={muted}>
                        <th className="text-left p-2">#</th>
                        <th className="text-left p-2">Video ID</th>
                        <th className="text-right p-2">Play count</th>
                        <th className="text-right p-2">Likes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {latestTop10.map((row) => (
                        <tr key={row.position} className={isDark ? 'border-zinc-800' : ''} style={{ borderBottomWidth: 1 }}>
                          <td className={`p-2 ${text}`}>{row.position}</td>
                          <td className={`p-2 ${text} font-mono text-xs truncate max-w-[200px]`} title={row.videoIdentifier}>
                            {row.videoIdentifier || '—'}
                          </td>
                          <td className="p-2 text-right">{formatNumber(row.playCount)}</td>
                          <td className="p-2 text-right">{formatNumber(row.likes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className={`${base} rounded-2xl border p-6`}>
              <h2 className={`text-lg font-semibold mb-4 ${text}`}>Daily total impressions (sum of top 10)</h2>
              {dailyTotals.length === 0 ? (
                <p className={muted}>No daily history yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <svg viewBox={`0 0 400 ${chartHeight}`} className="w-full min-w-[280px] max-w-full" preserveAspectRatio="xMidYMid meet">
                    <polyline
                      fill="none"
                      stroke={isDark ? 'rgb(34, 211, 238)' : 'rgb(6, 182, 212)'}
                      strokeWidth="2"
                      points={dailyTotals
                        .map((d, i) => {
                          const t = dailyTotals.length > 1 ? i / (dailyTotals.length - 1) : 0;
                          const x = padding.left + t * innerW;
                          const y = padding.top + innerH - (d.totalViews / maxTotal) * innerH;
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                    <text
                      x={padding.left}
                      y={padding.top + 12}
                      className="text-[10px] fill-current"
                      fill={isDark ? '#a1a1aa' : '#6b7280'}
                    >
                      Max: {formatNumber(maxTotal)}
                    </text>
                    {dailyTotals.length > 0 && (
                      <text
                        x={400 - padding.right}
                        y={chartHeight - 6}
                        className="text-[10px] fill-current"
                        fill={isDark ? '#71717a' : '#9ca3af'}
                        textAnchor="end"
                      >
                        {dailyTotals[0].date} → {dailyTotals[dailyTotals.length - 1].date}
                      </text>
                    )}
                  </svg>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { ArrowLeft, ExternalLink, Loader2 } from 'lucide-react';

const formatNumber = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n ?? 0);
};

export default function BrandImpressions() {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const [brands, setBrands] = useState([]);
  const [selectedBrandId, setSelectedBrandId] = useState(null);
  const [series, setSeries] = useState([]);
  const [loadingBrands, setLoadingBrands] = useState(true);
  const [loadingDaily, setLoadingDaily] = useState(false);

  useEffect(() => {
    if (user?.email?.toLowerCase() !== 'info@showstop.ai') {
      navigate('/trend-spotter');
      return;
    }
    fetch('/api/brand-impressions/brands', { credentials: 'include' })
      .then((r) => r.json())
      .then((json) => {
        if (json.success) setBrands(json.brands || []);
      })
      .finally(() => setLoadingBrands(false));
  }, [user, navigate]);

  useEffect(() => {
    if (!selectedBrandId) {
      setSeries([]);
      return;
    }
    setLoadingDaily(true);
    fetch(`/api/brand-impressions/daily?brandId=${selectedBrandId}`, { credentials: 'include' })
      .then((r) => r.json())
      .then((json) => {
        if (json.success) setSeries(json.series || []);
      })
      .finally(() => setLoadingDaily(false));
  }, [selectedBrandId]);

  const selectedBrand = brands.find((b) => b.id === selectedBrandId);
  const base = isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200';
  const text = isDark ? 'text-white' : 'text-gray-900';
  const muted = isDark ? 'text-zinc-400' : 'text-gray-600';

  if (user?.email?.toLowerCase() !== 'info@showstop.ai') {
    return null;
  }

  return (
    <div className={`min-h-screen ${isDark ? 'bg-zinc-950' : 'bg-gray-50'}`}>
      <div className="max-w-4xl mx-auto px-4 py-6">
        <Link
          to="/admin"
          className={`inline-flex items-center gap-2 text-sm mb-6 ${isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-600 hover:text-gray-900'}`}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Admin
        </Link>
        <h1 className={`text-2xl font-bold mb-2 ${text}`}>Brand social impressions</h1>
        <p className={`text-sm mb-4 ${muted}`}>
          Daily total video impressions per platform (TikTok + Instagram). Data is collected at midnight PST.
        </p>
        <Link
          to="/brand-top-videos"
          className={`inline-block text-sm mb-6 ${isDark ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-600 hover:text-cyan-700'}`}
        >
          📊 Example Brand: daily top 10 video impressions →
        </Link>

        {loadingBrands ? (
          <div className="flex items-center gap-2 text-zinc-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading brands…
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 mb-6">
              {brands.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setSelectedBrandId(b.id)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    selectedBrandId === b.id
                      ? 'bg-cyan-500 text-white'
                      : isDark ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700' : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>

            {selectedBrand && (
              <div className={`${base} rounded-2xl border p-6`}>
                <div className="flex flex-wrap items-center gap-4 mb-4">
                  <h2 className={`text-lg font-semibold ${text}`}>{selectedBrand.name}</h2>
                  {selectedBrand.tiktok_handle && (
                    <a
                      href={`https://www.tiktok.com/@${selectedBrand.tiktok_handle}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`text-sm flex items-center gap-1 ${isDark ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-600 hover:text-cyan-700'}`}
                    >
                      TikTok @{selectedBrand.tiktok_handle}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {selectedBrand.instagram_handle && (
                    <a
                      href={`https://www.instagram.com/${selectedBrand.instagram_handle}/`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`text-sm flex items-center gap-1 ${isDark ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-600 hover:text-cyan-700'}`}
                    >
                      Instagram @{selectedBrand.instagram_handle}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                {loadingDaily ? (
                  <div className="flex items-center gap-2 text-zinc-500 py-8">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Loading daily data…
                  </div>
                ) : series.length === 0 ? (
                  <p className={`py-8 ${muted}`}>No daily data yet. Run the midnight PST cron to collect brand impressions.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className={muted}>
                          <th className="text-left p-2">Date</th>
                          <th className="text-right p-2">TikTok views</th>
                          <th className="text-right p-2">Instagram views</th>
                          <th className="text-right p-2">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {series.map((row) => (
                          <tr key={row.date} className={isDark ? 'border-zinc-800' : 'border-gray-100'} style={{ borderBottomWidth: 1 }}>
                            <td className={`p-2 ${text}`}>{row.date}</td>
                            <td className="p-2 text-right">{formatNumber(row.tiktok)}</td>
                            <td className="p-2 text-right">{formatNumber(row.instagram)}</td>
                            <td className="p-2 text-right font-medium">{formatNumber(row.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

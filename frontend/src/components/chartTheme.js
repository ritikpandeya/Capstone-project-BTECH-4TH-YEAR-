// Shared colours for recharts so every screen uses the same palette
export const COLORS = ['#8b5cf6', '#3b82f6', '#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#fb923c', '#a78bfa', '#94a3b8'];
export const C = { income: '#34d399', expense: '#8b5cf6', blue: '#3b82f6', cyan: '#22d3ee', grid: 'rgba(148,163,255,.10)' };
export const tooltipStyle = { contentStyle: { background: '#1a2442', border: '1px solid rgba(148,163,255,.24)', borderRadius: 12, color: '#eef1ff' }, itemStyle: { color: '#eef1ff' }, labelStyle: { color: '#c3cbe8', fontWeight: 600 }, cursor: { fill: 'rgba(139,92,246,.08)' } };
export const kfmt = (v) => (Math.abs(v) >= 100000 ? (v / 100000).toFixed(1).replace('.0', '') + 'L' : Math.abs(v) >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : v);

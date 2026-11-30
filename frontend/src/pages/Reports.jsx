import { useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LineChart, Line, PieChart, Pie, Cell } from 'recharts';
import { api, download } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import EmptyState from '../components/EmptyState.jsx';
import KpiCard from '../components/KpiCard.jsx';
import Icon from '../components/Icon.jsx';
import { useToast } from '../components/Toast.jsx';
import { COLORS, C, tooltipStyle, kfmt } from '../components/chartTheme.js';
import { inr, monthLabel, thisMonth } from '../utils/format.js';

export default function Reports() {
  const toast = useToast();
  const m = thisMonth();
  const [range, setRange] = useState({ from: m + '-01', to: '' });
  const monthly = useLoad(() => api.reports.monthly(12), []);
  const cats = useLoad(() => api.reports.categories(range.from, range.to), [range.from, range.to]);
  const setR = (k, v) => {
    const n = { ...range, [k]: v };
    if (n.from && n.to && n.from > n.to) return toast('"From" must not be after "To".', 'error');
    setRange(n);
  };

  return (
    <>
      <Async state={monthly}>
        {(d) => {
          if (d.months.every((x) => x.count === 0)) return <div className="card"><EmptyState icon="chart" title="No data to report" text="Add transactions to see analytics and monthly reports." /></div>;
          const rows = d.months.map((x) => ({ ...x, label: monthLabel(x.month, true) }));
          const active = d.months.filter((x) => x.count > 0);
          const totInc = active.reduce((a, x) => a + x.income, 0);
          const totExp = active.reduce((a, x) => a + x.expense, 0);
          const avgExp = active.length ? totExp / active.length : 0;
          const best = active.length ? active.reduce((a, x) => (x.savings > a.savings ? x : a)) : null;
          return (
            <>
              <div className="grid kpis">
                <KpiCard icon="arrowDown" tone="pos" label="Income (12 mo)" value={inr(totInc)} sub={`${active.length} active month(s)`} />
                <KpiCard icon="arrowUp" tone="neg" label="Expenses (12 mo)" value={inr(totExp)} sub="Net of refunds" />
                <KpiCard icon="gauge" tone="blue" label="Avg monthly spend" value={inr(Math.round(avgExp))} sub="Across active months" />
                <KpiCard icon="piggy" tone="pos" label="Best savings month" value={best ? inr(best.savings) : '—'} sub={best ? monthLabel(best.month) : ''} />
              </div>
              <section className="card">
                <div className="card-head"><h2>Monthly income vs expenses</h2><button className="btn ghost sm" onClick={() => download(api.transactions.exportUrl())}><Icon name="download" size={15} />Export all (CSV)</button></div>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={rows} barGap={4}>
                    <CartesianGrid vertical={false} stroke={C.grid} /><XAxis dataKey="label" axisLine={false} tickLine={false} /><YAxis tickFormatter={kfmt} width={48} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipStyle} formatter={(v) => inr(v)} /><Legend />
                    <Bar dataKey="income" name="Income" fill={C.income} radius={[6, 6, 0, 0]} /><Bar dataKey="expense" name="Expenses" fill={C.expense} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </section>
              <div className="grid two">
                <section className="card">
                  <div className="card-head"><h2>Savings trend</h2></div>
                  <ResponsiveContainer width="100%" height={230}>
                    <LineChart data={rows}>
                      <CartesianGrid vertical={false} stroke={C.grid} /><XAxis dataKey="label" axisLine={false} tickLine={false} /><YAxis tickFormatter={kfmt} width={48} axisLine={false} tickLine={false} />
                      <Tooltip {...tooltipStyle} formatter={(v) => inr(v)} />
                      <Line type="monotone" dataKey="savings" name="Savings" stroke={C.cyan} strokeWidth={3} dot={{ r: 3, fill: C.cyan }} />
                    </LineChart>
                  </ResponsiveContainer>
                </section>
                <section className="card">
                  <div className="card-head"><h2>Monthly report</h2></div>
                  <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}><table style={{ minWidth: 440 }}>
                    <thead><tr><th>Month</th><th className="r">Income</th><th className="r">Expenses</th><th className="r">Savings</th></tr></thead>
                    <tbody>{[...d.months].reverse().map((x) => (
                      <tr key={x.month}><td>{monthLabel(x.month)}</td><td className="r num">{inr(x.income)}</td><td className="r num">{inr(x.expense)}</td><td className={`r num ${x.savings < 0 ? 'neg' : 'pos'}`}>{inr(x.savings)}</td></tr>
                    ))}</tbody>
                  </table></div>
                </section>
              </div>
            </>
          );
        }}
      </Async>

      <section className="card">
        <div className="card-head"><h2>Category report</h2></div>
        <div className="form-row">
          <label>From<input type="date" value={range.from} onChange={(e) => e.target.value && setR('from', e.target.value)} /></label>
          <label>To<input type="date" value={range.to} onChange={(e) => setR('to', e.target.value)} /></label>
        </div>
        <Async state={cats}>
          {(d) => d.categories.length === 0 ? <p className="muted" style={{ marginTop: 14 }}>No spending between {d.from} and {d.to}.</p> : (
            <>
              <p className="muted" style={{ marginTop: 14 }}>Net spending {d.from} to {d.to}: <b className="num" style={{ color: 'var(--ink)' }}>{inr(d.total)}</b></p>
              <div className="grid two">
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart><Pie data={d.categories} dataKey="amount" nameKey="category" innerRadius={55} outerRadius={95} paddingAngle={3} stroke="none">{d.categories.map((c, i) => <Cell key={c.category} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip {...tooltipStyle} formatter={(v) => inr(v)} /></PieChart>
                </ResponsiveContainer>
                <div className="table-wrap"><table style={{ minWidth: 380 }}>
                  <thead><tr><th>Category</th><th className="r">Amount</th><th className="r">Share</th><th className="r">Txns</th></tr></thead>
                  <tbody>{d.categories.map((c, i) => (
                    <tr key={c.category}><td><span className="legend" style={{ display: 'inline-flex' }}><li style={{ padding: 0 }}><i style={{ background: COLORS[i % COLORS.length] }} />{c.category}</li></span></td><td className="r num">{inr(c.amount)}</td><td className="r num">{c.percent}%</td><td className="r num">{c.count}</td></tr>
                  ))}</tbody>
                </table></div>
              </div>
            </>
          )}
        </Async>
      </section>
    </>
  );
}

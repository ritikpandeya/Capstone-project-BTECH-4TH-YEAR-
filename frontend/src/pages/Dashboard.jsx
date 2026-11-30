import { useState } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, AreaChart, Area, XAxis, YAxis, CartesianGrid } from 'recharts';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import KpiCard from '../components/KpiCard.jsx';
import EmptyState from '../components/EmptyState.jsx';
import Icon from '../components/Icon.jsx';
import { useToast } from '../components/Toast.jsx';
import { COLORS, C, tooltipStyle, kfmt } from '../components/chartTheme.js';
import { fmtDate, inr, monthLabel, thisMonth } from '../utils/format.js';

export default function Dashboard({ go }) {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [range, setRange] = useState({ from: '', to: '' });
  const state = useLoad(() => api.dashboard({ month, ...range }), [month, range.from, range.to]);

  const setR = (k, v, d) => {
    const next = { ...(range.from || range.to ? range : { from: d.from, to: d.to }), [k]: v };
    if (next.from && next.to && next.from > next.to) return toast('"From" date must not be after "To" date.', 'error');
    setRange(next);
  };

  return (
    <Async state={state}>
      {(d) => {
        if (!d.hasData) return (
          <div className="card"><EmptyState icon="receipt" title="No transactions yet" text="Add your first transaction, import an alert, or restore the demo data from Settings.">
            <button className="btn" onClick={() => go('editor')}><Icon name="plus" size={18} />Add transaction</button>
          </EmptyState></div>
        );
        const t = d.totals;
        const h = d.health;
        const hc = h.score >= 75 ? '#34d399' : h.score >= 55 ? '#3b82f6' : h.score >= 35 ? '#fbbf24' : '#f87171';
        const trend = d.trend.map((m) => ({ ...m, label: monthLabel(m.month, true) }));
        return (
          <>
            {d.demoCount > 0 && <div className="banner">Demo data is loaded — replace it with your own transactions any time in <button className="link" onClick={() => go('settings')}>Settings</button>.</div>}

            <div className="toolbar" style={{ justifyContent: 'space-between' }}>
              <label style={{ minWidth: 190 }}>Month <input type="month" value={month} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setRange({ from: '', to: '' }); } }} /></label>
              <span className="muted">Showing {monthLabel(d.month)}</span>
            </div>

            <div className="grid split-main">
              <section className="card hero">
                <div className="label">Total balance</div>
                <div className="big">{inr(t.balance)}</div>
                <div className="hero-row">
                  <div><small>Income · {monthLabel(d.month, true)}</small><b>{inr(t.income)}</b></div>
                  <div><small>Expenses</small><b>{inr(t.expenses)}</b></div>
                  <div><small>Savings</small><b>{inr(t.savings)}</b></div>
                  <div><small>Savings rate</small><b>{t.savingsRate === null ? '—' : t.savingsRate + '%'}</b></div>
                </div>
                <div style={{ height: 120, marginTop: 14, marginLeft: -8, marginRight: -8, position: 'relative', zIndex: 1 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trend}>
                      <defs><linearGradient id="heroFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fff" stopOpacity=".45" /><stop offset="100%" stopColor="#fff" stopOpacity="0" /></linearGradient></defs>
                      <Area type="monotone" dataKey="expense" stroke="#fff" strokeWidth={2} fill="url(#heroFill)" name="Expenses" />
                      <Tooltip {...tooltipStyle} formatter={(v) => inr(v)} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
              <section className="card">
                <div className="card-head"><h2>Financial health</h2><span className="tag violet">{h.label}</span></div>
                <div className="health">
                  <div className="ring" style={{ background: `conic-gradient(${hc} ${h.score * 3.6}deg, rgba(148,163,255,.14) 0)` }}><span>{h.score}</span></div>
                  <p className="muted small">Score out of 100, calculated from your own data. Hover a row for the exact rule.</p>
                </div>
                {h.components.map((c) => (
                  <div key={c.name} className="comp" title={c.rule}>
                    <div className="row-between" style={{ margin: '0 0 5px' }}><span>{c.name}</span><b className="num">{c.points}/{c.max}</b></div>
                    <div className="bar"><i style={{ width: (c.points / c.max) * 100 + '%', background: hc }} /></div>
                  </div>
                ))}
              </section>
            </div>

            <div className="grid kpis">
              <KpiCard icon="arrowDown" tone="pos" label="Income" value={inr(t.income)} sub={monthLabel(d.month)} />
              <KpiCard icon="arrowUp" tone="neg" label="Expenses" value={inr(t.expenses)} sub="Net of refunds" />
              <KpiCard icon="piggy" tone={t.savings < 0 ? 'neg' : 'pos'} label="Savings" value={inr(t.savings)} sub="Income − expenses" />
              <KpiCard icon="trend" tone={d.comparison ? (d.comparison.changePercent > 0 ? 'neg' : 'pos') : 'blue'} label="Vs previous month" value={d.comparison ? (d.comparison.changePercent > 0 ? '▲ ' : '▼ ') + Math.abs(d.comparison.changePercent) + '%' : '—'}
                sub={d.comparison ? `${inr(d.comparison.previousExpenses)} in ${monthLabel(d.comparison.previousMonth)}` : 'No previous-month data'} />
            </div>

            <div className="grid two">
              <section className="card">
                <div className="card-head"><h2>Spending by category</h2></div>
                {d.categories.length === 0 ? <p className="muted">No expenses in this month.</p> : (
                  <div className="chart-split">
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Pie data={d.categories} dataKey="amount" nameKey="category" innerRadius={58} outerRadius={92} paddingAngle={3} stroke="none">
                          {d.categories.map((c, i) => <Cell key={c.category} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <Tooltip {...tooltipStyle} formatter={(v) => inr(v)} />
                      </PieChart>
                    </ResponsiveContainer>
                    <ul className="legend">
                      {d.categories.map((c, i) => <li key={c.category}><i style={{ background: COLORS[i % COLORS.length] }} />{c.category}<b>{inr(c.amount)}</b></li>)}
                    </ul>
                  </div>
                )}
              </section>
              <section className="card">
                <div className="card-head"><h2>Income vs expenses · 6 months</h2></div>
                <ResponsiveContainer width="100%" height={230}>
                  <AreaChart data={trend}>
                    <defs>
                      <linearGradient id="gInc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.income} stopOpacity=".5" /><stop offset="100%" stopColor={C.income} stopOpacity="0" /></linearGradient>
                      <linearGradient id="gExp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.expense} stopOpacity=".55" /><stop offset="100%" stopColor={C.expense} stopOpacity="0" /></linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} /><YAxis tickFormatter={kfmt} width={44} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipStyle} formatter={(v) => inr(v)} />
                    <Area type="monotone" dataKey="income" name="Income" stroke={C.income} strokeWidth={2.5} fill="url(#gInc)" />
                    <Area type="monotone" dataKey="expense" name="Expenses" stroke={C.expense} strokeWidth={2.5} fill="url(#gExp)" />
                  </AreaChart>
                </ResponsiveContainer>
              </section>

              <section className="card">
                <div className="card-head"><h2>Budget usage</h2><button className="btn ghost sm" onClick={() => go('budgets')}>Manage</button></div>
                {d.budgets.length === 0 ? <p className="muted">No budgets for this month. <button className="link" onClick={() => go('budgets')}>Create one</button></p> :
                  d.budgets.map((b) => (
                    <div key={b.id} className="comp">
                      <div className="row-between" style={{ margin: '0 0 5px' }}><span>{b.category} {b.status === 'over' && <em className="tag red">Over</em>}{b.status === 'warning' && <em className="tag amber">Near limit</em>}</span><span className="num muted">{inr(b.spent)} / {inr(b.limit)}</span></div>
                      <div className={`bar ${b.status}`}><i style={{ width: Math.min(100, b.percentUsed) + '%' }} /></div>
                    </div>
                  ))}
              </section>
              <section className="card">
                <div className="card-head"><h2>Date-range summary</h2></div>
                <div className="form-row">
                  <label>From <input type="date" value={range.from || d.range.from} onChange={(e) => e.target.value && setR('from', e.target.value, d.range)} /></label>
                  <label>To <input type="date" value={range.to || d.range.to} onChange={(e) => e.target.value && setR('to', e.target.value, d.range)} /></label>
                </div>
                <div className="row-between"><span className="muted">Income</span><b className="pos num">{inr(d.range.income)}</b></div>
                <div className="row-between"><span className="muted">Expenses</span><b className="num">{inr(d.range.expenses)}</b></div>
                <div className="row-between"><span className="muted">Net</span><b className={`num ${d.range.net < 0 ? 'neg' : 'pos'}`}>{inr(d.range.net)}</b></div>
                <div className="row-between"><span className="muted">Transactions</span><b className="num">{d.range.count}</b></div>
                <div style={{ marginTop: 14 }}>
                  <h2 style={{ fontSize: 13 }}>Payment methods</h2>
                  {d.paymentMethods.length === 0 ? <p className="muted small">No expenses this month.</p> : d.paymentMethods.map((p) => (
                    <div key={p.method} className="comp" style={{ margin: '8px 0' }}>
                      <div className="row-between" style={{ margin: '0 0 4px' }}><span>{p.method}</span><span className="muted num">{inr(p.amount)} · {p.percent}%</span></div>
                      <div className="bar"><i style={{ width: p.percent + '%', background: 'linear-gradient(90deg,#3b82f6,#22d3ee)' }} /></div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="card span2">
                <div className="card-head"><h2>Recent transactions</h2><button className="btn ghost sm" onClick={() => go('transactions')}>View all</button></div>
                {d.recent.map((t) => (
                  <div key={t.id} className="tx-row">
                    <div className={`avatar ${t.type}`}>{(t.merchant || t.category).slice(0, 2).toUpperCase()}</div>
                    <div className="grow"><b>{t.description}</b><small>{t.merchant || t.category} · {t.category} · {fmtDate(t.date)}</small></div>
                    <b className={`num ${t.type === 'expense' ? '' : 'pos'}`}>{t.type === 'expense' ? '-' : '+'}{inr(t.amount)}</b>
                  </div>
                ))}
              </section>
            </div>
          </>
        );
      }}
    </Async>
  );
}

import { useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell } from 'recharts';
import { api } from '../api.js';
import useLoad from '../utils/useLoad.js';
import Async from '../components/Async.jsx';
import KpiCard from '../components/KpiCard.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { COLORS, C, tooltipStyle, kfmt } from '../components/chartTheme.js';
import { fmtDate, inr, monthLabel, thisMonth } from '../utils/format.js';

// Income & Expenses: everything is computed from the real /dashboard, /reports and /transactions endpoints
function addMonth(m, n) { const d = new Date(m + '-01T00:00:00'); d.setMonth(d.getMonth() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }

function Feed({ items, type, go }) {
  if (!items.length) return <p className="muted">No {type === 'income' ? 'income' : 'expenses'} recorded this month.</p>;
  return items.map((t) => (
    <div key={t.id} className="tx-row" style={{ cursor: 'pointer' }} onClick={() => go('editor', t.id)}>
      <div className={`avatar ${t.type}`}>{(t.merchant || t.category).slice(0, 2).toUpperCase()}</div>
      <div className="grow"><b>{t.description}</b><small>{t.category} · {fmtDate(t.date)}</small></div>
      <b className={`num ${type === 'income' ? 'pos' : ''}`}>{type === 'income' ? '+' : '-'}{inr(t.amount)}</b>
    </div>
  ));
}

export default function IncomeExpenses({ go }) {
  const [month, setMonth] = useState(thisMonth());
  const dash = useLoad(() => api.dashboard({ month }), [month]);
  const monthly = useLoad(() => api.reports.monthly(6), []);
  const next = addMonth(month, 1);
  const to = new Date(next + '-01T00:00:00'); to.setDate(0);
  const toStr = `${month}-${String(to.getDate()).padStart(2, '0')}`;
  const inc = useLoad(() => api.transactions.list({ type: 'income', from: month + '-01', to: toStr, pageSize: 100, sort: 'amount_desc' }), [month]);
  const exp = useLoad(() => api.transactions.list({ type: 'expense', from: month + '-01', to: toStr, pageSize: 8, sort: 'amount_desc' }), [month]);

  return (
    <>
      <div className="toolbar">
        <div className="seg"><button onClick={() => setMonth(addMonth(month, -1))}>←</button><button className="active">{monthLabel(month)}</button><button onClick={() => setMonth(addMonth(month, 1))}>→</button></div>
        <label style={{ maxWidth: 190 }}><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" /></label>
      </div>

      <Async state={dash}>
        {(d) => (
          <div className="grid kpis">
            <KpiCard icon="arrowDown" tone="pos" label="Total income" value={inr(d.totals.income)} sub={monthLabel(d.month)} />
            <KpiCard icon="arrowUp" tone="neg" label="Total expenses" value={inr(d.totals.expenses)} sub="Net of refunds" />
            <KpiCard icon="wallet" tone={d.totals.savings < 0 ? 'neg' : 'pos'} label="Net cash flow" value={inr(d.totals.savings)} sub="Income − expenses" />
            <KpiCard icon="gauge" tone="blue" label="Savings rate" value={d.totals.savingsRate === null ? '—' : d.totals.savingsRate + '%'} sub={d.totals.savingsRate === null ? 'No income this month' : 'of income saved'} />
          </div>
        )}
      </Async>

      <section className="card">
        <div className="card-head"><h2>Cash flow · last 6 months</h2></div>
        <Async state={monthly}>
          {(m) => (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={m.months.map((x) => ({ ...x, label: monthLabel(x.month, true) }))} barGap={4}>
                <CartesianGrid vertical={false} stroke={C.grid} /><XAxis dataKey="label" axisLine={false} tickLine={false} /><YAxis tickFormatter={kfmt} width={46} axisLine={false} tickLine={false} />
                <Tooltip {...tooltipStyle} formatter={(v) => inr(v)} /><Legend />
                <Bar dataKey="income" name="Income" fill={C.income} radius={[6, 6, 0, 0]} /><Bar dataKey="expense" name="Expenses" fill={C.expense} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Async>
      </section>

      <div className="grid two">
        <section className="card">
          <div className="card-head"><h2>Income sources</h2><span className="tag green">{inc.data ? inc.data.total : 0} entries</span></div>
          <Async state={inc}>
            {(d) => {
              const by = {};
              d.items.forEach((t) => { by[t.category] = (by[t.category] || 0) + t.amount; });
              const pie = Object.entries(by).map(([name, value]) => ({ name, value }));
              return (
                <>
                  {pie.length > 0 && (
                    <div className="chart-split">
                      <ResponsiveContainer width="100%" height={170}><PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={42} outerRadius={70} paddingAngle={3} stroke="none">{pie.map((p, i) => <Cell key={p.name} fill={COLORS[(i + 3) % COLORS.length]} />)}</Pie><Tooltip {...tooltipStyle} formatter={(v) => inr(v)} /></PieChart></ResponsiveContainer>
                      <ul className="legend">{pie.map((p, i) => <li key={p.name}><i style={{ background: COLORS[(i + 3) % COLORS.length] }} />{p.name}<b>{inr(p.value)}</b></li>)}</ul>
                    </div>
                  )}
                  <Feed items={d.items.slice(0, 8)} type="income" go={go} />
                </>
              );
            }}
          </Async>
        </section>
        <section className="card">
          <div className="card-head"><h2>Biggest expenses</h2><button className="btn ghost sm" onClick={() => go('transactions')}>All transactions</button></div>
          <Async state={exp}>{(d) => <Feed items={d.items} type="expense" go={go} />}</Async>
        </section>
      </div>
      {dash.data && !dash.data.hasData && <div className="card"><EmptyState icon="receipt" title="No data yet" text="Add a transaction to see your cash flow." /></div>}
    </>
  );
}

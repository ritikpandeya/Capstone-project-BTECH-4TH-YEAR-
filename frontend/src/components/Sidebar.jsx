import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../api.js';
import { platformLabel } from '../utils/platform.js';

// id, icon, label, title (page heading), group
export const NAV = [
  { id: 'dashboard', icon: 'dashboard', label: 'Dashboard', title: 'Dashboard', group: 'Overview' },
  { id: 'transactions', icon: 'list', label: 'Transactions', title: 'Transactions', group: 'Overview' },
  { id: 'cashflow', icon: 'swap', label: 'Income & Expenses', title: 'Income & Expenses', group: 'Overview' },
  { id: 'budgets', icon: 'target', label: 'Budgets', title: 'Budgets', group: 'Overview' },
  { id: 'reports', icon: 'chart', label: 'Analytics & Reports', title: 'Analytics & Reports', group: 'Intelligence' },
  { id: 'insights', icon: 'sparkles', label: 'AI Insights', title: 'AI Financial Insights', group: 'Intelligence' },
  { id: 'ml', icon: 'brain', label: 'ML Model', title: 'ML Category Model', group: 'Intelligence' },
  { id: 'sms', icon: 'sms', label: 'SMS Inbox', title: 'SMS Inbox', group: 'Integrations', badge: true },
  { id: 'gmail', icon: 'mail', label: 'Gmail', title: 'Gmail Integration', group: 'Integrations' },
  { id: 'devices', icon: 'device', label: 'Connected Devices', title: 'Connected Devices', group: 'Integrations' },
  { id: 'settings', icon: 'settings', label: 'Settings', title: 'Settings', group: 'System' },
];
// Page ids that exist but are not in the menu
export const EXTRA_PAGES = [{ id: 'editor', title: 'Add Transaction' }];
// Old links (#import) keep working
export const ALIASES = { import: 'sms' };

// Number of SMS waiting for review (real data from the backend; silently hidden if the backend is offline)
function usePendingSms() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const tick = () => api.sms.inbox().then((r) => live && setN(r.items.length)).catch(() => live && setN(0));
    tick();
    const t = setInterval(tick, 30000);
    return () => { live = false; clearInterval(t); };
  }, []);
  return n;
}

export default function Sidebar({ page, go }) {
  const pending = usePendingSms();
  const groups = [...new Set(NAV.map((n) => n.group))];
  return (
    <aside className="sidebar">
      <div className="brand"><span className="logo">₹</span><div><b>SmartSpend AI</b><small>Smart money, simply</small></div></div>
      <nav aria-label="Main">
        {groups.map((g) => (
          <div key={g}>
            <div className="nav-group">{g}</div>
            {NAV.filter((n) => n.group === g).map((n) => (
              <button key={n.id} className={`nav-item ${page === n.id ? 'active' : ''}`} aria-current={page === n.id ? 'page' : undefined} onClick={() => go(n.id)}>
                <Icon name={n.icon} />{n.label}
                {n.badge && pending > 0 && <span className="badge">{pending}</span>}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="side-foot">
        <b><Icon name="shield" size={15} />Private by design</b>
        Insights are rule-based; categories use a local ML model. Your data stays in your own database. · {platformLabel}
      </div>
    </aside>
  );
}

// Phone layout: 4 shortcuts + centre "add" button + "More" sheet with every other screen
export function TabBar({ page, go }) {
  const [open, setOpen] = useState(false);
  const pending = usePendingSms();
  const main = ['dashboard', 'transactions', 'insights'];
  const item = (id) => NAV.find((n) => n.id === id);
  const inMore = !main.includes(page) && page !== 'editor';
  useEffect(() => { setOpen(false); }, [page]);
  return (
    <>
      <nav className="tabbar" aria-label="Primary">
        <button className={page === 'dashboard' ? 'active' : ''} onClick={() => go('dashboard')}><Icon name="dashboard" />Home</button>
        <button className={page === 'transactions' ? 'active' : ''} onClick={() => go('transactions')}><Icon name="list" />Activity</button>
        <button className="fab" aria-label="Add transaction" onClick={() => go('editor')}><Icon name="plus" size={24} strokeWidth={2.4} /></button>
        <button className={page === 'insights' ? 'active' : ''} onClick={() => go('insights')}><Icon name="sparkles" />Insights</button>
        <button className={inMore ? 'active' : ''} onClick={() => setOpen(true)} aria-haspopup="dialog"><Icon name="more" />More{pending > 0 && ' •'}</button>
      </nav>
      {open && (
        <>
          <div className="sheet-backdrop" onClick={() => setOpen(false)} />
          <div className="sheet" role="dialog" aria-label="All screens">
            <div className="grab" />
            <div className="sheet-grid">
              {NAV.filter((n) => !['dashboard', 'transactions', 'insights'].includes(n.id) || false).map((n) => (
                <button key={n.id} className={`sheet-item ${page === n.id ? 'active' : ''}`} onClick={() => go(n.id)}>
                  <Icon name={n.icon} size={22} />{n.label}{n.badge && pending > 0 ? ` (${pending})` : ''}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}

import { useEffect, useState } from 'react';
import Sidebar, { TabBar, NAV, EXTRA_PAGES, ALIASES } from './components/Sidebar.jsx';
import Icon from './components/Icon.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Transactions from './pages/Transactions.jsx';
import TransactionEditor from './pages/TransactionEditor.jsx';
import IncomeExpenses from './pages/IncomeExpenses.jsx';
import Budgets from './pages/Budgets.jsx';
import Insights from './pages/Insights.jsx';
import SmsInbox from './pages/SmsInbox.jsx';
import GmailPage from './pages/GmailPage.jsx';
import Devices from './pages/Devices.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import MLModel from './pages/MLModel.jsx';

const IDS = [...NAV.map((n) => n.id), ...EXTRA_PAGES.map((p) => p.id)];
const fromHash = () => {
  const h = location.hash.replace('#', '');
  const id = ALIASES[h] || h;
  return IDS.includes(id) ? id : 'dashboard';
};

export default function App() {
  const [page, setPage] = useState(fromHash());
  const [editId, setEditId] = useState(null);

  useEffect(() => {
    const onHash = () => setPage(fromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // go('editor', 12) opens the editor for transaction 12; go('editor') opens an empty form
  const go = (p, id = null) => {
    setEditId(p === 'editor' ? id : null);
    location.hash = p;
    setPage(p);
    window.scrollTo({ top: 0 });
  };

  const meta = NAV.find((n) => n.id === page) || EXTRA_PAGES.find((n) => n.id === page);
  const title = page === 'editor' && editId ? 'Edit Transaction' : meta?.title;
  return (
    <div className="layout">
      <Sidebar page={page} go={go} />
      <main className="main">
        <header className="topbar">
          <div><h1>{title}</h1></div>
          <div className="top-actions">
            {page !== 'editor' && <button className="btn" onClick={() => go('editor')} aria-label="Add transaction"><Icon name="plus" size={18} strokeWidth={2.4} /><span className="lbl">Add transaction</span></button>}
          </div>
        </header>
        <div className="page" key={page + (editId || '')}>
          {page === 'dashboard' && <Dashboard go={go} />}
          {page === 'transactions' && <Transactions go={go} />}
          {page === 'editor' && <TransactionEditor id={editId} go={go} />}
          {page === 'cashflow' && <IncomeExpenses go={go} />}
          {page === 'budgets' && <Budgets />}
          {page === 'reports' && <Reports />}
          {page === 'insights' && <Insights go={go} />}
          {page === 'ml' && <MLModel />}
          {page === 'sms' && <SmsInbox go={go} />}
          {page === 'gmail' && <GmailPage />}
          {page === 'devices' && <Devices go={go} />}
          {page === 'settings' && <Settings go={go} />}
        </div>
      </main>
      <TabBar page={page} go={go} />
    </div>
  );
}

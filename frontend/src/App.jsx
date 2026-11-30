
import { useEffect, useState } from 'react';
import { api, getAuthToken, clearAuthToken } from './api.js';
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
  const [authenticated, setAuthenticated] = useState(Boolean(getAuthToken()));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  useEffect(() => {
    const onHash = () => setPage(fromHash());
    const onUnauthorized = () => {
      clearAuthToken();
      setAuthenticated(false);
      setLoginError('Your session has expired. Please log in again.');
    };

    window.addEventListener('hashchange', onHash);
    window.addEventListener('smartspend:unauthorized', onUnauthorized);

    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('smartspend:unauthorized', onUnauthorized);
    };
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);

    try {
      await api.auth.login(username.trim(), password);
      setAuthenticated(true);
      setPassword('');
    } catch (error) {
      setLoginError(error.message || 'Login failed. Please try again.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    clearAuthToken();
    setAuthenticated(false);
    setUsername('');
    setPassword('');
    setLoginError('');
  };

  const go = (p, id = null) => {
    setEditId(p === 'editor' ? id : null);
    location.hash = p;
    setPage(p);
    window.scrollTo({ top: 0 });
  };

  if (!authenticated) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: '#f3f5fa',
        padding: 20,
        fontFamily: 'Inter, Arial, sans-serif'
      }}>
        <form onSubmit={handleLogin} style={{
          width: '100%',
          maxWidth: 410,
          padding: 36,
          background: '#ffffff',
          borderRadius: 18,
          boxShadow: '0 12px 40px rgba(20,30,60,0.10)',
          boxSizing: 'border-box'
        }}>
          <div style={{
            width: 52,
            height: 52,
            display: 'grid',
            placeItems: 'center',
            borderRadius: 14,
            background: '#e9edff',
            color: '#4255d4',
            fontSize: 25,
            fontWeight: 800,
            marginBottom: 22
          }}>S</div>

          <h1 style={{ fontSize: 27, margin: '0 0 8px', color: '#172033' }}>
            SmartSpend AI
          </h1>
          <p style={{ color: '#697386', margin: '0 0 28px', fontSize: 14 }}>
            Sign in to manage your personal finances.
          </p>

          <label style={{ display: 'block', fontSize: 14, fontWeight: 600, marginBottom: 8, color: '#273247' }}>
            Username
          </label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Enter your username"
            autoComplete="username"
            required
            style={{
              width: '100%',
              padding: '13px 14px',
              border: '1px solid #dce1eb',
              borderRadius: 9,
              marginBottom: 19,
              boxSizing: 'border-box',
              fontSize: 14
            }}
          />

          <label style={{ display: 'block', fontSize: 14, fontWeight: 600, marginBottom: 8, color: '#273247' }}>
            Password
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            autoComplete="current-password"
            required
            style={{
              width: '100%',
              padding: '13px 14px',
              border: '1px solid #dce1eb',
              borderRadius: 9,
              marginBottom: 18,
              boxSizing: 'border-box',
              fontSize: 14
            }}
          />

          {loginError && (
            <p role="alert" style={{
              color: '#c62828',
              background: '#fff0f0',
              padding: 11,
              borderRadius: 8,
              fontSize: 13
            }}>{loginError}</p>
          )}

          <button
            type="submit"
            disabled={loggingIn}
            style={{
              width: '100%',
              padding: 14,
              background: loggingIn ? '#8994dc' : '#4659d5',
              color: '#ffffff',
              border: 0,
              borderRadius: 9,
              fontWeight: 700,
              fontSize: 15,
              cursor: loggingIn ? 'wait' : 'pointer',
              marginTop: 8
            }}
          >
            {loggingIn ? 'Signing in...' : 'Sign In'}
          </button>

          <p style={{
            textAlign: 'center',
            color: '#8992a3',
            fontSize: 12,
            margin: '22px 0 0'
          }}>
            SmartSpend AI · Personal Expense Tracker
          </p>
        </form>
      </div>
    );
  }

  const meta = NAV.find((n) => n.id === page) || EXTRA_PAGES.find((n) => n.id === page);
  const title = page === 'editor' && editId ? 'Edit Transaction' : meta?.title;

  return (
    <div className="layout">
      <Sidebar page={page} go={go} />
      <main className="main">
        <header className="topbar">
          <div><h1>{title}</h1></div>
          <div className="top-actions">
            {page !== 'editor' && (
              <button className="btn" onClick={() => go('editor')} aria-label="Add transaction">
                <Icon name="plus" size={18} strokeWidth={2.4} />
                <span className="lbl">Add transaction</span>
              </button>
            )}
            <button className="btn" onClick={handleLogout}>
              Log out
            </button>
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

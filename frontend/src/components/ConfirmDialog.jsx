import { createContext, useCallback, useContext, useEffect, useState } from 'react';

const Ctx = createContext(() => Promise.resolve(false));
export const useConfirm = () => useContext(Ctx);

// Usage: const ok = await confirm({ title, message, confirmText, danger })
export function ConfirmProvider({ children }) {
  const [st, setSt] = useState(null);
  const ask = useCallback((opts) => new Promise((resolve) => setSt({ ...opts, resolve })), []);
  const close = (v) => { st.resolve(v); setSt(null); };

  useEffect(() => {
    if (!st) return;
    const onKey = (e) => { if (e.key === 'Escape') { st.resolve(false); setSt(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [st]);

  return (
    <Ctx.Provider value={ask}>
      {children}
      {st && (
        <div className="overlay" onClick={() => close(false)}>
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cd-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="cd-title">{st.title || 'Are you sure?'}</h3>
            <p>{st.message}</p>
            <div className="row-actions">
              <button className="btn ghost" onClick={() => close(false)}>Cancel</button>
              <button className={`btn ${st.danger ? 'danger' : ''}`} autoFocus onClick={() => close(true)}>{st.confirmText || 'Confirm'}</button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

import Spinner from './Spinner.jsx';
import Icon from './Icon.jsx';

// Shows a loader, an error card with retry, or the children once data is ready
export default function Async({ state, children }) {
  if (state.loading && !state.data) return <Spinner />;
  if (state.error) return (
    <div className="card error-card">
      <h3><Icon name="alert" size={18} /> Something went wrong</h3>
      <p className="muted">{state.error}</p>
      <button className="btn" onClick={state.reload}><Icon name="refresh" size={16} />Try again</button>
    </div>
  );
  return state.data ? children(state.data) : null;
}

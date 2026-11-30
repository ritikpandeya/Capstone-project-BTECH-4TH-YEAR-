import Icon from './Icon.jsx';

// tone: '' (violet) | 'pos' | 'neg' | 'blue'. `icon` is an Icon name.
export default function KpiCard({ label, value, sub, tone = '', icon }) {
  return (
    <div className={`card kpi ${tone}`}>
      <div className="kpi-top"><span>{label}</span>{icon && <span className="kpi-ico"><Icon name={icon} size={18} /></span>}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

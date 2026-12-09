import { useState } from 'react';
import { parseRupeesToPaise } from '../../utils/money.js';

export default function MoneyInput({
  value,
  valueInPaise,
  onChange,
  onPaiseChange,
  onChangePaise,
  label,
  error,
  placeholder = '0.00',
  disabled = false,
  id,
  name,
}) {
  const [localText, setLocalText] = useState(() =>
    value !== undefined && value !== null
      ? String(value)
      : Number.isInteger(valueInPaise)
      ? (valueInPaise / 100).toFixed(2)
      : ''
  );

  const displayed = value !== undefined && value !== null ? String(value) : localText;
  const notifyPaise = onPaiseChange || onChangePaise;

  const handleChange = (e) => {
    const raw = e.target.value;
    setLocalText(raw);
    if (onChange) onChange(raw);
    if (notifyPaise) {
      notifyPaise(parseRupeesToPaise(raw));
    }
  };

  return (
    <div>
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
          {label}
        </label>
      )}
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
          ₹
        </span>
        <input
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          value={displayed}
          onChange={handleChange}
          placeholder={placeholder}
          disabled={disabled}
          className="w-full pl-8 pr-3 py-2 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-trust-500/20 focus:border-trust-500 disabled:bg-slate-50"
        />
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

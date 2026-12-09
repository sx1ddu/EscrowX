import { formatPaise } from '../../utils/money.js';

export default function MoneyDisplay({ paise, className = '' }) {
  return <span className={`font-mono tabular-nums ${className}`}>{formatPaise(paise)}</span>;
}

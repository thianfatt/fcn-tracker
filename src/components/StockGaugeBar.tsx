import type { StockEvaluation } from '../../shared/types.ts';
import { formatNumber, formatSignedPercent } from '../../shared/fcnCalculations.ts';

interface StockGaugeBarProps {
  evaluation: StockEvaluation;
}

export function StockGaugeBar({ evaluation }: StockGaugeBarProps) {
  const { stock, effectivePrice, gaugePercent, status, pctToStrike, pctToKnockOut } = evaluation;

  const tooltip =
    effectivePrice !== null
      ? `Price: ${formatNumber(effectivePrice)} | Strike: ${formatNumber(
          stock.strikePrice
        )} (${pctToStrike != null ? formatSignedPercent(pctToStrike, 1) : '—'}) | KO: ${formatNumber(
          stock.knockOutPrice
        )} (${pctToKnockOut != null ? formatSignedPercent(pctToKnockOut, 1) : '—'})`
      : `Strike: ${formatNumber(stock.strikePrice)} | KO: ${formatNumber(stock.knockOutPrice)}`;

  return (
    <div className="gauge-wrap" title={tooltip}>
      <div className="gauge-track" aria-label={tooltip}>
        <div className="gauge-zone-strike" />
        <div className="gauge-zone-mid" />
        <div className="gauge-zone-ko" />
        <div className="gauge-tick gauge-tick-strike" />
        <div className="gauge-tick gauge-tick-ko" />
        {gaugePercent !== null && status !== 'UNKNOWN' && (
          <div
            className={`gauge-pin ${status}`}
            style={{ left: `${gaugePercent}%` }}
          />
        )}
      </div>
      <div className="gauge-labels mono">
        <span>Strike {formatNumber(stock.strikePrice)}</span>
        <span>KO {formatNumber(stock.knockOutPrice)}</span>
      </div>
    </div>
  );
}

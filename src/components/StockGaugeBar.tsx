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
    <div className="md-gauge-wrap" title={tooltip}>
      <div className="md-gauge-track" aria-label={tooltip}>
        <div className="md-gauge-zone-strike" />
        <div className="md-gauge-zone-mid" />
        <div className="md-gauge-zone-ko" />
        <div className="md-gauge-tick md-gauge-tick-strike" />
        <div className="md-gauge-tick md-gauge-tick-ko" />
        {gaugePercent !== null && status !== 'UNKNOWN' && (
          <div
            className={`md-gauge-pin ${status}`}
            style={{ left: `${gaugePercent}%` }}
          />
        )}
      </div>
      <div className="md-gauge-labels md-label-small tabular-nums">
        <span>Strike {formatNumber(stock.strikePrice)}</span>
        <span>KO {formatNumber(stock.knockOutPrice)}</span>
      </div>
    </div>
  );
}

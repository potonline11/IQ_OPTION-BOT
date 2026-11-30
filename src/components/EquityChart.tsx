import React from "react";
import type { EquityPoint } from "../types";

interface EquityChartProps {
  points: EquityPoint[];
  startingBalance: number;
}

export const EquityChart: React.FC<EquityChartProps> = ({ points, startingBalance }) => {
  const width = 420;
  const height = 160;
  const padX = 12;
  const padY = 16;

  const data = points.length > 0 ? points : [{ time: Date.now(), balance: startingBalance, pnl: 0 }];
  const values = data.map((p) => p.balance);
  const minVal = Math.min(startingBalance, ...values);
  const maxVal = Math.max(startingBalance, ...values);
  const range = Math.max(1, maxVal - minVal);
  const minBound = minVal - range * 0.15;
  const maxBound = maxVal + range * 0.15;

  const toX = (idx: number) =>
    data.length <= 1 ? width / 2 : padX + (idx / (data.length - 1)) * (width - padX * 2);
  const toY = (val: number) =>
    padY + ((maxBound - val) / (maxBound - minBound)) * (height - padY * 2);

  const linePath = data
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(i).toFixed(1)} ${toY(pt.balance).toFixed(1)}`)
    .join(" ");

  const areaPath =
    data.length > 1
      ? `${linePath} L ${toX(data.length - 1).toFixed(1)} ${height - padY} L ${toX(0).toFixed(1)} ${height - padY} Z`
      : "";

  const latestBalance = data[data.length - 1].balance;
  const isPositive = latestBalance >= startingBalance;
  const strokeColor = isPositive ? "#10B981" : "#EF4444";
  const baseLineY = toY(startingBalance);

  return (
    <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold text-white">กราฟการเติบโตของพอร์ต (Equity Curve)</h3>
          <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
            ทุนตั้งต้น ${startingBalance.toFixed(2)} · ปัจจุบัน ${latestBalance.toFixed(2)}
          </p>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40 overflow-visible"
        role="img"
        aria-label="กราฟการเติบโตของพอร์ต"
      >
        <defs>
          <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.25" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Starting balance baseline */}
        <line
          x1={padX}
          y1={baseLineY}
          x2={width - padX}
          y2={baseLineY}
          stroke="#334155"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {areaPath && <path d={areaPath} fill="url(#equityGrad)" />}
        {data.length > 1 && (
          <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2" />
        )}

        {data.map((pt, idx) => (
          <circle
            key={idx}
            cx={toX(idx)}
            cy={toY(pt.balance)}
            r={idx === data.length - 1 ? 4 : 2.2}
            fill={strokeColor}
          />
        ))}
      </svg>
    </div>
  );
};

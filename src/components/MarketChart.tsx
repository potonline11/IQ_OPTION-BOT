import React, { useEffect, useRef, useState } from "react";
import type { Candle, StrategyConfig, TradeRecord } from "../types";
import { calculateBollinger, calculateEMA, calculateRSI } from "../utils/indicators";

interface MarketChartProps {
  candles: Candle[];
  strategy: StrategyConfig;
  activeTrades: TradeRecord[];
  digits: number;
  secondsToNextCandle: number;
}

export const MarketChart: React.FC<MarketChartProps> = ({
  candles,
  strategy,
  activeTrades,
  digits,
  secondsToNextCandle,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visibleCount = 60;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || candles.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = 380;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    // Clear background
    ctx.fillStyle = "#0E131D";
    ctx.fillRect(0, 0, width, height);

    const closes = candles.map((c) => c.close);
    const emaFast = calculateEMA(closes, strategy.emaFastPeriod);
    const emaSlow = calculateEMA(closes, strategy.emaSlowPeriod);
    const bb = calculateBollinger(candles, strategy.bbPeriod, strategy.bbStdDev);
    const rsi = calculateRSI(closes, strategy.rsiPeriod);

    const startIdx = Math.max(0, candles.length - visibleCount);
    const slice = candles.slice(startIdx);

    const padLeft = 12;
    const padRight = 72;
    const padTop = 16;
    const mainBottom = 262;
    const rsiTop = 282;
    const rsiBottom = 356;

    const plotWidth = width - padLeft - padRight;
    const stepX = plotWidth / Math.max(slice.length, 1);
    const candleW = Math.max(3, Math.min(10, stepX * 0.62));

    // Compute min/max price across candles + BB + EMAs
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = 0; i < slice.length; i++) {
      const globalIdx = startIdx + i;
      const c = slice[i];
      minP = Math.min(minP, c.low);
      maxP = Math.max(maxP, c.high);
      if (bb.lower[globalIdx] !== null) minP = Math.min(minP, bb.lower[globalIdx]!);
      if (bb.upper[globalIdx] !== null) maxP = Math.max(maxP, bb.upper[globalIdx]!);
      if (emaFast[globalIdx] !== null) {
        minP = Math.min(minP, emaFast[globalIdx]!);
        maxP = Math.max(maxP, emaFast[globalIdx]!);
      }
      if (emaSlow[globalIdx] !== null) {
        minP = Math.min(minP, emaSlow[globalIdx]!);
        maxP = Math.max(maxP, emaSlow[globalIdx]!);
      }
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || minP === maxP) {
      minP -= 0.001;
      maxP += 0.001;
    }
    const pricePad = (maxP - minP) * 0.08;
    minP -= pricePad;
    maxP += pricePad;

    const priceToY = (p: number) =>
      padTop + ((maxP - p) / (maxP - minP)) * (mainBottom - padTop);

    // Horizontal price grid
    ctx.strokeStyle = "rgba(30, 41, 59, 0.7)";
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = "#64748b";
    ctx.textAlign = "left";

    const gridSteps = 5;
    for (let g = 0; g <= gridSteps; g++) {
      const y = padTop + (g / gridSteps) * (mainBottom - padTop);
      const priceVal = maxP - (g / gridSteps) * (maxP - minP);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.fillText(priceVal.toFixed(digits), width - padRight + 6, y + 4);
    }

    // Bollinger Bands shaded fill
    ctx.beginPath();
    let startedFill = false;
    for (let i = 0; i < slice.length; i++) {
      const gIdx = startIdx + i;
      const u = bb.upper[gIdx];
      if (u === null) continue;
      const x = padLeft + i * stepX + stepX / 2;
      if (!startedFill) {
        ctx.moveTo(x, priceToY(u));
        startedFill = true;
      } else {
        ctx.lineTo(x, priceToY(u));
      }
    }
    for (let i = slice.length - 1; i >= 0; i--) {
      const gIdx = startIdx + i;
      const l = bb.lower[gIdx];
      if (l === null) continue;
      const x = padLeft + i * stepX + stepX / 2;
      ctx.lineTo(x, priceToY(l));
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(59, 130, 246, 0.06)";
    ctx.fill();

    // Helper to draw indicator line
    const drawSeries = (series: (number | null)[], color: string, dashed = false, lw = 1.4) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < slice.length; i++) {
        const val = series[startIdx + i];
        if (val === null) continue;
        const x = padLeft + i * stepX + stepX / 2;
        const y = priceToY(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    drawSeries(bb.upper, "rgba(96, 165, 250, 0.45)", true, 1);
    drawSeries(bb.lower, "rgba(96, 165, 250, 0.45)", true, 1);
    drawSeries(emaSlow, "#38BDF8", false, 1.6); // EMA 200
    drawSeries(emaFast, "#F59E0B", false, 1.6); // EMA 50

    // Candlesticks
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      const xCenter = padLeft + i * stepX + stepX / 2;
      const isBull = c.close >= c.open;
      const color = isBull ? "#10B981" : "#EF4444";

      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xCenter, yHigh);
      ctx.lineTo(xCenter, yLow);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(xCenter - candleW / 2, bodyTop, candleW, bodyHeight);
    }

    // Active trade entry lines
    for (const trade of activeTrades) {
      if (trade.assetId !== strategy.assetId) continue;
      if (trade.entryPrice >= minP && trade.entryPrice <= maxP) {
        const yEntry = priceToY(trade.entryPrice);
        ctx.save();
        ctx.strokeStyle = trade.direction === "CALL" ? "#10B981" : "#EF4444";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, yEntry);
        ctx.lineTo(width - padRight, yEntry);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = trade.direction === "CALL" ? "#059669" : "#DC2626";
        ctx.fillRect(padLeft + 4, yEntry - 9, 86, 16);
        ctx.fillStyle = "#ffffff";
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(`${trade.direction} $${trade.stake}`, padLeft + 8, yEntry + 2);
      }
    }

    // Current live price line & label
    const lastCandle = slice[slice.length - 1];
    const lastY = priceToY(lastCandle.close);
    ctx.save();
    ctx.strokeStyle = "#94a3b8";
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, lastY);
    ctx.lineTo(width - padRight, lastY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = lastCandle.close >= lastCandle.open ? "#10B981" : "#EF4444";
    ctx.fillRect(width - padRight + 2, lastY - 9, 68, 18);
    ctx.fillStyle = "#0B0F17";
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillText(lastCandle.close.toFixed(digits), width - padRight + 6, lastY + 4);

    // Separator between Price & RSI Sub-pane
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mainBottom + 10);
    ctx.lineTo(width, mainBottom + 10);
    ctx.stroke();

    // RSI Sub-pane
    const rsiToY = (val: number) => rsiBottom - (val / 100) * (rsiBottom - rsiTop);

    // Overbought & Oversold reference lines
    const obY = rsiToY(strategy.rsiOverbought);
    const osY = rsiToY(strategy.rsiOversold);
    ctx.save();
    ctx.strokeStyle = "rgba(239, 68, 68, 0.35)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, obY);
    ctx.lineTo(width - padRight, obY);
    ctx.stroke();

    ctx.strokeStyle = "rgba(16, 185, 129, 0.35)";
    ctx.beginPath();
    ctx.moveTo(padLeft, osY);
    ctx.lineTo(width - padRight, osY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#64748b";
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(String(strategy.rsiOverbought), width - padRight + 6, obY + 3);
    ctx.fillText(String(strategy.rsiOversold), width - padRight + 6, osY + 3);

    // RSI Curve
    ctx.strokeStyle = "#A78BFA";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let rsiStarted = false;
    for (let i = 0; i < slice.length; i++) {
      const val = rsi[startIdx + i];
      if (val === null) continue;
      const x = padLeft + i * stepX + stepX / 2;
      const y = rsiToY(val);
      if (!rsiStarted) {
        ctx.moveTo(x, y);
        rsiStarted = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    const lastRsi = rsi[candles.length - 1];
    ctx.fillStyle = "#94a3b8";
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(
      `RSI(${strategy.rsiPeriod}): ${lastRsi !== null ? lastRsi.toFixed(1) : "--"}`,
      padLeft + 4,
      rsiTop + 10
    );

    // Hover crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < slice.length) {
      const hx = padLeft + hoverIdx * stepX + stepX / 2;
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, rsiBottom);
      ctx.stroke();
      ctx.restore();
    }
  }, [candles, strategy, activeTrades, digits, hoverIdx]);

  const startIdx = Math.max(0, candles.length - visibleCount);
  const inspectedCandle =
    hoverIdx !== null && candles[startIdx + hoverIdx]
      ? candles[startIdx + hoverIdx]
      : candles[candles.length - 1];

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padLeft = 12;
    const padRight = 72;
    const plotWidth = rect.width - padLeft - padRight;
    const count = Math.min(visibleCount, candles.length);
    const stepX = plotWidth / Math.max(count, 1);
    const idx = Math.floor((x - padLeft) / stepX);
    if (idx >= 0 && idx < count) setHoverIdx(idx);
    else setHoverIdx(null);
  };

  return (
    <div className="bg-[#111824] border border-slate-800 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-white">กราฟแท่งเทียน M1</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-amber-400 font-mono">EMA {strategy.emaFastPeriod}</span>
          <span className="text-sky-400 font-mono">EMA {strategy.emaSlowPeriod}</span>
          <span className="text-blue-400 font-mono">
            BB({strategy.bbPeriod}, {strategy.bbStdDev})
          </span>
          <span className="text-violet-400 font-mono">RSI({strategy.rsiPeriod})</span>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-400">
          {inspectedCandle && (
            <span className="hidden sm:inline">
              O:{inspectedCandle.open.toFixed(digits)} H:{inspectedCandle.high.toFixed(digits)} L:
              {inspectedCandle.low.toFixed(digits)} C:{inspectedCandle.close.toFixed(digits)}
            </span>
          )}
          <span className="text-slate-300">
            ปิดแท่ง :00 ใน{" "}
            <strong className="text-white">{String(secondsToNextCandle).padStart(2, "0")}s</strong>
          </span>
        </div>
      </div>

      <div ref={containerRef} className="w-full relative">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          className="block w-full cursor-crosshair"
        />
      </div>
    </div>
  );
};

import React from "react";
import {
  Play,
  Square,
  OctagonAlert,
  RotateCcw,
  TrendingUp,
  TrendingDown,
  FlaskConical,
} from "lucide-react";
import type { DashboardState } from "../types";
import { MarketChart } from "./MarketChart";
import { EquityChart } from "./EquityChart";

interface OverviewPanelProps {
  state: DashboardState;
  actionLoading: string | null;
  onStartBot: () => void;
  onStopBot: () => void;
  onEmergencyStop: () => void;
  onResetGuard: () => void;
  onTriggerMockSignal: (direction: "CALL" | "PUT") => void;
  onSetMockPayout: (assetId: string, payout: number) => void;
  onNavigateTab: (tab: "strategy" | "money" | "connection" | "logs") => void;
}

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  state,
  actionLoading,
  onStartBot,
  onStopBot,
  onEmergencyStop,
  onResetGuard,
  onTriggerMockSignal,
  onSetMockPayout,
  onNavigateTab,
}) => {
  const {
    botStatus,
    circuitBreakerReason,
    connection,
    strategy,
    money,
    stats,
    assets,
    candles,
    latestSignal,
    activeTrades,
    tradeHistory,
    equityHistory,
    logs,
    secondsToNextCandle,
  } = state;

  const activeAsset = assets.find((a) => a.id === strategy.assetId) || assets[0];
  const digits = activeAsset?.digits ?? 5;
  const isRunning = botStatus === "running";
  const isHalted = botStatus === "emergency_stopped" || botStatus === "circuit_breaker";
  const isPnlPositive = stats.dailyPnl >= 0;

  return (
    <div className="space-y-6">
      {/* Primary Control Bar */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
            <span className="text-white font-semibold text-sm">{activeAsset?.label}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Payout{" "}
              <strong
                className={
                  (activeAsset?.payout ?? 0) < money.minPayoutPercent
                    ? "text-rose-400"
                    : "text-emerald-400"
                }
              >
                {activeAsset?.payout ?? 0}%
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Exp {strategy.expirationMinutes}m</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono uppercase">{money.mode}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono uppercase">
              {connection.accountType} ({connection.mode})
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1.5">
            {latestSignal?.reason || "กำลังรอข้อมูลแท่งเทียน M1"}
          </p>
        </div>

        {/* Big Action Buttons: START BOT / STOP BOT / EMERGENCY STOP */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={isRunning || isHalted || actionLoading !== null}
            onClick={onStartBot}
            className="px-6 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-semibold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>START BOT</span>
          </button>

          <button
            type="button"
            disabled={!isRunning || actionLoading !== null}
            onClick={onStopBot}
            className="px-5 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-sm font-semibold border border-slate-700 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Square className="w-4 h-4 fill-current" />
            <span>STOP BOT</span>
          </button>

          <button
            type="button"
            disabled={actionLoading !== null}
            onClick={onEmergencyStop}
            className="px-5 py-3 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <OctagonAlert className="w-4 h-4" />
            <span>EMERGENCY STOP</span>
          </button>
        </div>
      </div>

      {/* Circuit Breaker / Emergency Stop Alert Banner */}
      {isHalted && (
        <div className="bg-rose-950/40 border border-rose-500/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-rose-300">
              {botStatus === "emergency_stopped"
                ? "EMERGENCY STOP ทำงาน — บอทถูกสั่งหยุดฉุกเฉิน"
                : "CIRCUIT BREAKER ทำงาน — ระบบป้องกันพอร์ตสั่งหยุดบอทอัตโนมัติ"}
            </p>
            <p className="text-xs text-rose-200/80 mt-0.5">
              สาเหตุ: {circuitBreakerReason || "เข้าเงื่อนไขความปลอดภัย"}
            </p>
          </div>
          <button
            type="button"
            onClick={onResetGuard}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ปลดล็อก & รีเซ็ตสถานะ</span>
          </button>
        </div>
      )}

      {/* Disconnected Hint */}
      {connection.status !== "connected" && (
        <div className="bg-amber-950/30 border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-amber-200/90">
            <strong className="text-amber-300">ยังไม่ได้เชื่อมต่อ Pocket Option:</strong>{" "}
            ไปที่แท็บเชื่อมต่อเพื่อวางค่า <span className="font-semibold">SSID (Live WebSocket)</span> หรือเปิดโหมด Mock Simulation ก่อนเริ่มรันบอท
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("connection")}
            className="px-4 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-200 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            ตั้งค่าการเชื่อมต่อ
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">ยอดเงินคงเหลือ (Balance)</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
            ${stats.currentBalance.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            ทุนตั้งต้น ${stats.startingBalance.toFixed(2)} · {connection.accountType.toUpperCase()}
          </div>
        </div>

        <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">กำไร / ขาดทุนรายวัน (Daily PnL)</div>
          <div
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              isPnlPositive ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {isPnlPositive ? "+" : ""}${stats.dailyPnl.toFixed(2)}
          </div>
          <div
            className={`mt-1 text-xs font-mono tabular-nums ${
              isPnlPositive ? "text-emerald-400/80" : "text-rose-400/80"
            }`}
          >
            {isPnlPositive ? "+" : ""}
            {stats.dailyPnlPercent.toFixed(2)}% เทียบทุนเริ่มต้น
          </div>
        </div>

        <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">อัตราชนะ (Win Rate)</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
            {stats.winRate.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            <span className="text-emerald-400">{stats.wins} ชนะ</span>
            {" · "}
            <span className="text-rose-400">{stats.losses} แพ้</span>
            {" · "}
            <span>แพ้ติดกัน {stats.consecutiveLosses}/{money.maxConsecutiveLosses}</span>
          </div>
        </div>

        <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">ขนาดไม้ถัดไป (Next Stake)</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-400">
            ${stats.nextStake.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
            {money.mode === "fixed"
              ? "Fixed Amount"
              : money.mode === "compounding"
              ? `Compounding ชั้น ${stats.currentMmStep}/${money.maxCompoundSteps}`
              : `Martingale ไม้ ${stats.currentMmStep}/${money.maxMartingaleSteps}`}
          </div>
        </div>
      </div>

      {/* Main Chart + Equity & Open Trades Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-4">
          <MarketChart
            candles={candles}
            strategy={strategy}
            activeTrades={activeTrades}
            digits={digits}
            secondsToNextCandle={secondsToNextCandle}
          />

          {/* Live Confluence Readout Strip */}
          <div className="bg-[#111824] border border-slate-800 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
            <div>
              <div className="text-slate-400">Trend (EMA 50/200)</div>
              <div
                className={`mt-1 font-mono font-semibold ${
                  latestSignal?.trendBias === "BULLISH"
                    ? "text-emerald-400"
                    : latestSignal?.trendBias === "BEARISH"
                    ? "text-rose-400"
                    : "text-slate-300"
                }`}
              >
                {latestSignal?.trendBias ?? "NEUTRAL"}
              </div>
            </div>
            <div>
              <div className="text-slate-400">EMA {strategy.emaFastPeriod}</div>
              <div className="mt-1 font-mono tabular-nums text-amber-400">
                {latestSignal?.emaFast != null ? latestSignal.emaFast.toFixed(digits) : "--"}
              </div>
            </div>
            <div>
              <div className="text-slate-400">EMA {strategy.emaSlowPeriod}</div>
              <div className="mt-1 font-mono tabular-nums text-sky-400">
                {latestSignal?.emaSlow != null ? latestSignal.emaSlow.toFixed(digits) : "--"}
              </div>
            </div>
            <div>
              <div className="text-slate-400">RSI ({strategy.rsiPeriod})</div>
              <div
                className={`mt-1 font-mono tabular-nums font-semibold ${
                  latestSignal?.rsiZone === "OVERSOLD"
                    ? "text-emerald-400"
                    : latestSignal?.rsiZone === "OVERBOUGHT"
                    ? "text-rose-400"
                    : "text-violet-300"
                }`}
              >
                {latestSignal?.rsi != null ? latestSignal.rsi.toFixed(1) : "--"} ({latestSignal?.rsiZone ?? "NEUTRAL"})
              </div>
            </div>
            <div>
              <div className="text-slate-400">Bollinger Touch</div>
              <div className="mt-1 font-mono tabular-nums text-slate-200">
                {latestSignal?.bbTouch ?? "NONE"}
              </div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-4 space-y-4">
          <EquityChart points={equityHistory} startingBalance={stats.startingBalance} />

          {/* Active Open Trades */}
          <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-white">ออเดอร์ที่กำลังเปิดอยู่</h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {activeTrades.length} รายการ
              </span>
            </div>

            {activeTrades.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-500 border-t border-slate-800/80">
                ยังไม่มีออเดอร์ที่เปิดค้างอยู่ · ระบบจะยิงที่วินาที :00 เมื่อครบเงื่อนไข
              </div>
            ) : (
              <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
                {activeTrades.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between text-xs py-2 border-b border-slate-800/60 last:border-b-0"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        {t.direction === "CALL" ? (
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                        )}
                        <span className="font-semibold text-white">{t.symbol}</span>
                        <span
                          className={`font-mono font-semibold ${
                            t.direction === "CALL" ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {t.direction}
                        </span>
                      </div>
                      <div className="text-slate-400 font-mono tabular-nums mt-0.5">
                        Entry {t.entryPrice} · {t.expirationMinutes}m · {t.payoutPercent}%
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-white font-semibold">${t.stake.toFixed(2)}</div>
                      <div className="text-[11px] text-amber-400">OPEN</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Mock Simulation Sandbox Test Controls */}
          {connection.mode === "mock" && (
            <div className="bg-[#111824] border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <FlaskConical className="w-4 h-4 text-blue-400" />
                <span>Mock Simulation Test Tools</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                จำลองแท่งเทียน M1 Confluence เพื่อทดสอบการยิงออเดอร์, Money Management และ Circuit Breaker ได้ทันที
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => onTriggerMockSignal("CALL")}
                  className="px-3 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs font-medium cursor-pointer transition-colors"
                >
                  จำลองสัญญาณ CALL
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => onTriggerMockSignal("PUT")}
                  className="px-3 py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 text-rose-300 text-xs font-medium cursor-pointer transition-colors"
                >
                  จำลองสัญญาณ PUT
                </button>
              </div>
              {activeAsset && (
                <button
                  type="button"
                  onClick={() =>
                    onSetMockPayout(
                      activeAsset.id,
                      activeAsset.payout < 80 ? 92 : 74
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs cursor-pointer transition-colors"
                >
                  {activeAsset.payout < 80
                    ? `คืนค่า Payout ${activeAsset.symbol} เป็น 92%`
                    : `ทดสอบลด Payout ${activeAsset.symbol} เหลือ 74% (< 80% Guard)`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Compact Preview: Latest Logs & Latest Trades */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white">บันทึกการทำงานล่าสุด</h3>
            <button
              type="button"
              onClick={() => onNavigateTab("logs")}
              className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              ดูทั้งหมด
            </button>
          </div>
          <div className="space-y-1.5 font-mono text-xs max-h-44 overflow-y-auto border-t border-slate-800/80 pt-2.5">
            {logs.slice(0, 8).map((l) => (
              <div key={l.id} className="flex items-start gap-2 leading-relaxed">
                <span className="text-slate-500 shrink-0 tabular-nums">
                  {new Date(l.timestamp).toLocaleTimeString("th-TH", { hour12: false })}
                </span>
                <span
                  className={
                    l.level === "error"
                      ? "text-rose-400"
                      : l.level === "warn"
                      ? "text-amber-400"
                      : l.level === "signal"
                      ? "text-blue-400"
                      : l.level === "trade"
                      ? "text-emerald-400"
                      : "text-slate-300"
                  }
                >
                  [{l.category}] {l.message}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#111824] border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white">ประวัติการเทรดล่าสุด</h3>
            <button
              type="button"
              onClick={() => onNavigateTab("logs")}
              className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              ประวัติ & Export CSV
            </button>
          </div>
          {tradeHistory.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border-t border-slate-800/80">
              ยังไม่มีประวัติออเดอร์ที่ปิดแล้วในเซสชันนี้
            </div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-800/80">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800/80">
                    <th className="py-2 text-left font-medium">เวลา</th>
                    <th className="py-2 text-left font-medium">คู่เงิน</th>
                    <th className="py-2 text-left font-medium">ทิศทาง</th>
                    <th className="py-2 text-right font-medium">ไม้ ($)</th>
                    <th className="py-2 text-right font-medium">ผลลัพธ์</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums divide-y divide-slate-800/60">
                  {tradeHistory.slice(0, 5).map((t) => (
                    <tr key={t.id} className="hover:bg-slate-800/30">
                      <td className="py-2 text-slate-400">
                        {new Date(t.openedAt).toLocaleTimeString("th-TH", { hour12: false })}
                      </td>
                      <td className="py-2 text-slate-200">{t.symbol}</td>
                      <td
                        className={`py-2 font-semibold ${
                          t.direction === "CALL" ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {t.direction}
                      </td>
                      <td className="py-2 text-right text-slate-200">${t.stake.toFixed(2)}</td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          t.status === "WIN"
                            ? "text-emerald-400"
                            : t.status === "LOSS"
                            ? "text-rose-400"
                            : "text-slate-400"
                        }`}
                      >
                        {t.status} ({t.pnl >= 0 ? "+" : ""}${t.pnl.toFixed(2)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

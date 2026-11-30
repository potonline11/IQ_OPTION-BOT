import React, { useMemo, useState } from "react";
import { Download, Trash2, Search } from "lucide-react";
import type { TerminalLog, TradeRecord } from "../types";

interface LogsAndHistoryPanelProps {
  logs: TerminalLog[];
  tradeHistory: TradeRecord[];
  onClearLogs: () => Promise<void>;
  onExportCsv: () => Promise<void>;
}

export const LogsAndHistoryPanel: React.FC<LogsAndHistoryPanelProps> = ({
  logs,
  tradeHistory,
  onClearLogs,
  onExportCsv,
}) => {
  const [logFilter, setLogFilter] = useState<"ALL" | "SIGNAL" | "ORDER" | "GUARD">("ALL");
  const [resultFilter, setResultFilter] = useState<"ALL" | "WIN" | "LOSS" | "TIE">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [exporting, setExporting] = useState(false);

  const filteredLogs = useMemo(() => {
    if (logFilter === "ALL") return logs;
    return logs.filter((l) => l.category === logFilter);
  }, [logs, logFilter]);

  const filteredTrades = useMemo(() => {
    return tradeHistory.filter((t) => {
      if (resultFilter !== "ALL" && t.status !== resultFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          t.symbol.toLowerCase().includes(q) ||
          t.direction.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tradeHistory, resultFilter, searchQuery]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await onExportCsv();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Real-time Terminal Logs */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Terminal Execution Logs</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              บันทึกสแกนแท่งเทียน M1, ค่า RSI/EMA, การยิงออเดอร์ และแจ้งเตือน Circuit Breaker แบบเรียลไทม์
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              {(["ALL", "SIGNAL", "ORDER", "GUARD"] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLogFilter(cat)}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer ${
                    logFilter === cat
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClearLogs}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>ล้าง Logs</span>
            </button>
          </div>
        </div>

        <div className="p-4 bg-[#0B0F17] font-mono text-xs h-72 overflow-y-auto space-y-1.5">
          {filteredLogs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500">
              ไม่มีบันทึกในหมวดหมู่นี้
            </div>
          ) : (
            filteredLogs.map((log) => (
              <div key={log.id} className="flex items-start gap-2.5 leading-relaxed">
                <span className="text-slate-500 shrink-0 tabular-nums">
                  {new Date(log.timestamp).toLocaleTimeString("th-TH", { hour12: false })}
                </span>
                <span className="text-slate-500 shrink-0">[{log.category}]</span>
                <span
                  className={
                    log.level === "error"
                      ? "text-rose-400"
                      : log.level === "warn"
                      ? "text-amber-400"
                      : log.level === "signal"
                      ? "text-blue-400"
                      : log.level === "trade"
                      ? "text-emerald-400"
                      : "text-slate-300"
                  }
                >
                  {log.message}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Trade History Table & CSV Export */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">ตารางประวัติการเทรดย้อนหลัง</h2>
            <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
              ทั้งหมด {tradeHistory.length} รายการ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาคู่เงิน / ID..."
                className="pl-8 pr-3 py-1.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              {(["ALL", "WIN", "LOSS", "TIE"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setResultFilter(r)}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer ${
                    resultFilter === r
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={exporting || tradeHistory.length === 0}
              onClick={handleExport}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting ? "กำลัง Export..." : "Export CSV"}</span>
            </button>
          </div>
        </div>

        {filteredTrades.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            ยังไม่มีประวัติการเทรดที่ตรงกับตัวกรอง
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#0B0F17] text-slate-400 border-b border-slate-800">
                  <th className="py-2.5 px-4 text-left font-medium">เวลาเข้า</th>
                  <th className="py-2.5 px-4 text-left font-medium">บัญชี</th>
                  <th className="py-2.5 px-4 text-left font-medium">คู่เงิน</th>
                  <th className="py-2.5 px-4 text-left font-medium">ทิศทาง</th>
                  <th className="py-2.5 px-4 text-right font-medium">Exp</th>
                  <th className="py-2.5 px-4 text-right font-medium">Stake ($)</th>
                  <th className="py-2.5 px-4 text-right font-medium">Payout</th>
                  <th className="py-2.5 px-4 text-left font-medium">MM Step</th>
                  <th className="py-2.5 px-4 text-right font-medium">Entry → Exit</th>
                  <th className="py-2.5 px-4 text-right font-medium">ผลลัพธ์</th>
                  <th className="py-2.5 px-4 text-right font-medium">PnL ($)</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums divide-y divide-slate-800/70">
                {filteredTrades.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">
                      {new Date(t.openedAt).toLocaleTimeString("th-TH", { hour12: false })}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400 uppercase">{t.accountType}</td>
                    <td className="py-2.5 px-4 text-white font-medium whitespace-nowrap">
                      {t.symbol}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-semibold ${
                        t.direction === "CALL" ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {t.direction}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-300">
                      {t.expirationMinutes}m
                    </td>
                    <td className="py-2.5 px-4 text-right text-white">${t.stake.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{t.payoutPercent}%</td>
                    <td className="py-2.5 px-4 text-slate-400">
                      {t.mmMode} #{t.mmStep}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-400 whitespace-nowrap">
                      {t.entryPrice} → {t.exitPrice ?? "-"}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-semibold ${
                        t.status === "WIN"
                          ? "text-emerald-400"
                          : t.status === "LOSS"
                          ? "text-rose-400"
                          : "text-slate-400"
                      }`}
                    >
                      {t.status}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-semibold ${
                        t.pnl > 0
                          ? "text-emerald-400"
                          : t.pnl < 0
                          ? "text-rose-400"
                          : "text-slate-400"
                      }`}
                    >
                      {t.pnl >= 0 ? "+" : ""}${t.pnl.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

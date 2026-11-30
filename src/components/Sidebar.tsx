import React from "react";
import {
  Activity,
  Sliders,
  ShieldAlert,
  Link2,
  Terminal,
  X,
} from "lucide-react";
import type { BotStatus, ConnectionState } from "../types";

export type NavTab = "overview" | "strategy" | "money" | "connection" | "logs";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  botStatus: BotStatus;
  connection: ConnectionState;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "overview", label: "ภาพรวมและกราฟ", icon: Activity },
  { id: "strategy", label: "กลยุทธ์ M1 Confluence", icon: Sliders },
  { id: "money", label: "เดินเงิน & กันพอร์ตแตก", icon: ShieldAlert },
  { id: "connection", label: "เชื่อมต่อ Pocket Option", icon: Link2 },
  { id: "logs", label: "Logs & ประวัติเทรด", icon: Terminal },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  botStatus,
  connection,
  mobileOpen,
  onCloseMobile,
}) => {
  const activeBalance =
    connection.accountType === "demo" ? connection.demoBalance : connection.realBalance;

  const isConnected = connection.status === "connected";

  const content = (
    <aside className="w-64 h-full bg-[#0F141F] border-r border-slate-800/90 flex flex-col justify-between select-none">
      <div>
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80">
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            PocketQuant
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
            aria-label="ปิดเมนู"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="p-3 space-y-1" aria-label="เมนูหลัก">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer text-left ${
                  active
                    ? "bg-blue-600/15 text-blue-400 border border-blue-500/25"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-slate-800/80 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-400">Pocket Option</span>
          <span className="flex items-center gap-1.5 font-medium">
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected
                  ? "bg-emerald-500"
                  : connection.status === "connecting"
                  ? "bg-amber-400"
                  : "bg-slate-600"
              }`}
            />
            <span
              className={
                isConnected
                  ? "text-emerald-400"
                  : connection.status === "connecting"
                  ? "text-amber-300"
                  : "text-slate-400"
              }
            >
              {isConnected
                ? "Connected"
                : connection.status === "connecting"
                ? "Connecting"
                : "Disconnected"}
            </span>
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-400">สถานะบอท</span>
          <span
            className={`font-mono font-medium ${
              botStatus === "running"
                ? "text-emerald-400"
                : botStatus === "emergency_stopped" || botStatus === "circuit_breaker"
                ? "text-rose-400"
                : "text-slate-300"
            }`}
          >
            {botStatus === "running"
              ? "RUNNING"
              : botStatus === "emergency_stopped"
              ? "EMERGENCY STOP"
              : botStatus === "circuit_breaker"
              ? "CIRCUIT BREAKER"
              : "STANDBY"}
          </span>
        </div>

        <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between">
          <span className="text-slate-400">
            {connection.accountType === "demo" ? "Demo Balance" : "Real Balance"}
          </span>
          <span className="font-mono tabular-nums font-semibold text-white">
            ${activeBalance.toFixed(2)}
          </span>
        </div>

        <div className="text-[11px] text-slate-500 font-mono">
          {connection.mode === "mock"
            ? "Mode: Mock Simulation"
            : "Mode: Live WebSocket"}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block shrink-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};

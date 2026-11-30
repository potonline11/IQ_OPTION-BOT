import React, { useCallback, useEffect, useRef, useState } from "react";
import { Menu, LogOut, AlertCircle } from "lucide-react";
import type {
  AccountType,
  BridgeMode,
  DashboardState,
  MoneyManagementConfig,
  StrategyConfig,
} from "./types";
import { LoginView } from "./components/LoginView";
import { Sidebar, type NavTab } from "./components/Sidebar";
import { OverviewPanel } from "./components/OverviewPanel";
import { StrategyPanel } from "./components/StrategyPanel";
import { MoneyManagementPanel } from "./components/MoneyManagementPanel";
import { ConnectionPanel } from "./components/ConnectionPanel";
import { LogsAndHistoryPanel } from "./components/LogsAndHistoryPanel";

interface AuthMeta {
  loading: boolean;
  configured: boolean;
  envConfigured: boolean;
  token: string | null;
  username: string | null;
}

const TAB_TITLES: Record<NavTab, string> = {
  overview: "ภาพรวมพอร์ตและกราฟสด M1",
  strategy: "ตั้งค่ากลยุทธ์ M1 Confluence",
  money: "บริหารเงินทุน & Circuit Breaker",
  connection: "เชื่อมต่อบัญชี Pocket Option",
  logs: "Terminal Logs & ประวัติเทรด",
};

export function App() {
  const [auth, setAuth] = useState<AuthMeta>({
    loading: true,
    configured: true,
    envConfigured: false,
    token: null,
    username: null,
  });

  const [state, setState] = useState<DashboardState | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  // Check server auth configuration on mount
  useEffect(() => {
    let active = true;
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setAuth({
          loading: false,
          configured: Boolean(data.configured),
          envConfigured: Boolean(data.envConfigured),
          token: null,
          username: null,
        });
      })
      .catch(() => {
        if (!active) return;
        setAuth((prev) => ({ ...prev, loading: false }));
      });
    return () => {
      active = false;
    };
  }, []);

  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      if (!auth.token) throw new Error("Not authenticated");
      const headers = new Headers(options.headers || {});
      headers.set("Authorization", `Bearer ${auth.token}`);
      if (options.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }

      const res = await fetch(url, { ...options, headers });
      if (res.status === 401) {
        setAuth((prev) => ({ ...prev, token: null, username: null }));
        setState(null);
        throw new Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
      }
      return res;
    },
    [auth.token]
  );

  // Load initial state & open authenticated WebSocket when logged in
  useEffect(() => {
    if (!auth.token) return;
    let cancelled = false;

    authFetch("/api/state")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setState(data);
      })
      .catch((err) => {
        if (!cancelled) setBannerError(err.message);
      });

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(
      auth.token
    )}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "state") {
          setState(msg.data);
        } else if (msg.type === "tick") {
          setState((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              candles: msg.data.candles ?? prev.candles,
              latestSignal: msg.data.latestSignal ?? prev.latestSignal,
              secondsToNextCandle: msg.data.secondsToNextCandle ?? prev.secondsToNextCandle,
              assets: msg.data.assets ?? prev.assets,
              serverTime: msg.data.serverTime ?? prev.serverTime,
            };
          });
        }
      } catch {
        // Ignore malformed WS message
      }
    };

    return () => {
      cancelled = true;
      ws.close();
      wsRef.current = null;
    };
  }, [auth.token, authFetch]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setActionLoading(key);
    setBannerError(null);
    try {
      await fn();
    } catch (err: any) {
      setBannerError(err.message || "ดำเนินการไม่สำเร็จ");
    } finally {
      setActionLoading(null);
    }
  };

  const handleLogout = async () => {
    try {
      if (auth.token) {
        await authFetch("/api/auth/logout", { method: "POST" });
      }
    } catch {}
    wsRef.current?.close();
    setAuth((prev) => ({ ...prev, token: null, username: null }));
    setState(null);
  };

  const postAndSync = async (endpoint: string, body?: unknown) => {
    const res = await authFetch(endpoint, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.state) setState(data.state);
      throw new Error(data.error || "คำสั่งล้มเหลว");
    }
    if (data.state) setState(data.state);
    return data;
  };

  const handleExportCsv = async () => {
    const res = await authFetch("/api/trades/export");
    if (!res.ok) throw new Error("ไม่สามารถ Export CSV ได้");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pocket_option_trades_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (auth.loading) {
    return (
      <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center text-sm text-slate-400">
        กำลังตรวจสอบสถานะระบบ...
      </div>
    );
  }

  if (!auth.token) {
    return (
      <LoginView
        configured={auth.configured}
        envConfigured={auth.envConfigured}
        onAuthenticated={(token, username) =>
          setAuth((prev) => ({
            ...prev,
            configured: true,
            token,
            username,
          }))
        }
      />
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center text-sm text-slate-400">
        กำลังโหลดข้อมูล Dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        botStatus={state.botStatus}
        connection={state.connection}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* 3-Zone Top Bar */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800/90 bg-[#0F141F]/90 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-400 hover:text-white rounded-lg"
              aria-label="เปิดเมนู"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold text-white truncate">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
              <span className="uppercase">{state.connection.accountType}</span>
              <span aria-hidden="true">·</span>
              <span className="text-white font-semibold">
                ${state.stats.currentBalance.toFixed(2)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{auth.username}</span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {bannerError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{bannerError}</span>
              </div>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-rose-200 hover:text-white underline cursor-pointer shrink-0"
              >
                ปิด
              </button>
            </div>
          )}

          {activeTab === "overview" && (
            <OverviewPanel
              state={state}
              actionLoading={actionLoading}
              onStartBot={() => runAction("start", () => postAndSync("/api/bot/start"))}
              onStopBot={() => runAction("stop", () => postAndSync("/api/bot/stop"))}
              onEmergencyStop={() =>
                runAction("emergency", () => postAndSync("/api/bot/emergency-stop"))
              }
              onResetGuard={() => runAction("reset-guard", () => postAndSync("/api/bot/reset-guard"))}
              onTriggerMockSignal={(direction) =>
                runAction(`mock-${direction}`, () =>
                  postAndSync("/api/mock/trigger-signal", { direction })
                )
              }
              onSetMockPayout={(assetId, payout) =>
                runAction("mock-payout", () =>
                  postAndSync("/api/mock/set-payout", { assetId, payout })
                )
              }
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === "strategy" && (
            <StrategyPanel
              strategy={state.strategy}
              assets={state.assets}
              minPayoutPercent={state.money.minPayoutPercent}
              onSaveStrategy={(next: StrategyConfig) =>
                runAction("save-strategy", () => postAndSync("/api/config/strategy", next))
              }
            />
          )}

          {activeTab === "money" && (
            <MoneyManagementPanel
              money={state.money}
              currentBalance={state.stats.currentBalance}
              onSaveMoney={(next: MoneyManagementConfig) =>
                runAction("save-money", () => postAndSync("/api/config/money", next))
              }
              onResetDailyStats={() =>
                runAction("reset-daily", () => postAndSync("/api/bot/reset-daily"))
              }
            />
          )}

          {activeTab === "connection" && (
            <ConnectionPanel
              connection={state.connection}
              onConnectSsid={(payload: {
                ssid: string;
                accountType: AccountType;
                mode: BridgeMode;
                wsUrl?: string;
              }) => postAndSync("/api/connection/connect", payload)}
              onDisconnect={() => postAndSync("/api/connection/disconnect")}
              onTestConnection={() => postAndSync("/api/connection/test")}
              onSwitchAccountType={(accountType: AccountType) =>
                postAndSync("/api/connection/account-type", { accountType })
              }
              onSwitchMode={(payload: {
                mode: BridgeMode;
                ssid?: string;
                accountType: AccountType;
                wsUrl?: string;
              }) => postAndSync("/api/connection/mode", payload)}
            />
          )}

          {activeTab === "logs" && (
            <LogsAndHistoryPanel
              logs={state.logs}
              tradeHistory={state.tradeHistory}
              onClearLogs={async () => {
                const res = await authFetch("/api/logs", { method: "DELETE" });
                const data = await res.json();
                if (data.state) setState(data.state);
              }}
              onExportCsv={handleExportCsv}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;

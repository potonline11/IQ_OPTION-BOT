import React, { useState } from "react";
import {
  Wifi,
  WifiOff,
  CheckCircle2,
  AlertCircle,
  Activity,
  Terminal,
} from "lucide-react";
import type { AccountType, BridgeMode, ConnectionState } from "../types";

const WS_ENDPOINT_PRESETS = [
  {
    label: "Events Cluster (Default) — events-po.com",
    url: "wss://events-po.com/socket.io/?EIO=4&transport=websocket",
  },
  {
    label: "EU Primary — api-eu.po.market",
    url: "wss://api-eu.po.market/socket.io/?EIO=4&transport=websocket",
  },
  {
    label: "EU Demo Server — demo-api-eu.po.market",
    url: "wss://demo-api-eu.po.market/socket.io/?EIO=4&transport=websocket",
  },
  {
    label: "Live Alt — api-l.po.market",
    url: "wss://api-l.po.market/socket.io/?EIO=4&transport=websocket",
  },
  {
    label: "US North — api-us-north.po.market",
    url: "wss://api-us-north.po.market/socket.io/?EIO=4&transport=websocket",
  },
];

interface ConnectionPanelProps {
  connection: ConnectionState;
  onConnectSsid: (payload: {
    ssid: string;
    accountType: AccountType;
    mode: BridgeMode;
    wsUrl?: string;
  }) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onTestConnection: () => Promise<{ ok: boolean; message: string }>;
  onSwitchAccountType: (accountType: AccountType) => Promise<void>;
  onSwitchMode: (payload: {
    mode: BridgeMode;
    ssid?: string;
    accountType: AccountType;
    wsUrl?: string;
  }) => Promise<any>;
}

export const ConnectionPanel: React.FC<ConnectionPanelProps> = ({
  connection,
  onConnectSsid,
  onDisconnect,
  onTestConnection,
  onSwitchAccountType,
  onSwitchMode,
}) => {
  const [mode, setMode] = useState<BridgeMode>(connection.mode);
  const [wsUrl, setWsUrl] = useState<string>(
    connection.wsUrl || "wss://events-po.com/socket.io/?EIO=4&transport=websocket"
  );
  const [accountType, setAccountType] = useState<AccountType>(connection.accountType);
  const [ssidInput, setSsidInput] = useState("");

  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    setMode(connection.mode);
    setAccountType(connection.accountType);
    if (connection.wsUrl) setWsUrl(connection.wsUrl);
  }, [connection.mode, connection.accountType, connection.wsUrl]);

  const isConnected = connection.status === "connected";

  const statusLabel = isConnected
    ? "Connected"
    : connection.status === "connecting"
    ? "Connecting..."
    : connection.status === "error"
    ? "Error"
    : "Disconnected";

  const handleConnectSsid = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("connect");
    setFeedback(null);
    try {
      await onConnectSsid({ ssid: ssidInput, accountType, mode, wsUrl });
      setFeedback({
        ok: true,
        text:
          mode === "mock"
            ? "เชื่อมต่อ Mock Simulation Mode สำเร็จ พร้อมทดสอบระบบได้ทันที"
            : "เชื่อมต่อ Pocket Option Live WebSocket สำเร็จ (เปิดระบบตอบกลับ 42[\"pong-server\"] อัตโนมัติแล้ว)",
      });
    } catch (err: any) {
      setFeedback({ ok: false, text: err.message || "เชื่อมต่อไม่สำเร็จ" });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    setBusy("test");
    setFeedback(null);
    try {
      const res = await onTestConnection();
      setFeedback({ ok: res.ok, text: res.message });
    } catch (err: any) {
      setFeedback({ ok: false, text: err.message || "ทดสอบการเชื่อมต่อไม่สำเร็จ" });
    } finally {
      setBusy(null);
    }
  };

  const handleAccountSwitch = async (nextType: AccountType) => {
    setAccountType(nextType);
    await onSwitchAccountType(nextType);
  };

  const handleModeSwitch = async (nextMode: BridgeMode) => {
    setMode(nextMode);
    setBusy("mode");
    setFeedback(null);
    try {
      const res = await onSwitchMode({
        mode: nextMode,
        ssid: ssidInput.trim() || undefined,
        accountType,
        wsUrl,
      });
      const conn = res?.connection;
      if (nextMode === "live") {
        if (conn?.status === "connected") {
          setFeedback({
            ok: true,
            text: "เปลี่ยนเป็นโหมด Live WebSocket และเชื่อมต่อเซิร์ฟเวอร์ Pocket Option จริงสำเร็จ",
          });
        } else {
          setFeedback({
            ok: true,
            text: "เปลี่ยนเป็นโหมด Live WebSocket แล้ว กรุณาวางค่า SSID ด้านล่างเพื่อเริ่ม Handshake",
          });
        }
      } else {
        setFeedback({
          ok: true,
          text: "สลับเป็น Mock Simulation Mode แล้ว พร้อมทดสอบกราฟและบอทได้ทันที",
        });
      }
    } catch (err: any) {
      setFeedback({
        ok: false,
        text: err.message || "สลับโหมดเชื่อมต่อไม่สำเร็จ",
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Connection Overview & Mode Selector */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              สถานะการเชื่อมต่อ Pocket Option Bridge
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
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
                      : "text-slate-300"
                  }
                >
                  {statusLabel}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                {connection.mode === "mock" ? "Mock Simulation" : "Live WebSocket"}
              </span>
              {connection.lastLatencyMs !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Latency {connection.lastLatencyMs}ms
                  </span>
                </>
              )}
              {connection.ssidPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-500">SSID {connection.ssidPreview}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleTest}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{busy === "test" ? "กำลังทดสอบ..." : "ทดสอบสถานะการเชื่อมต่อ"}</span>
            </button>

            {isConnected && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={onDisconnect}
                className="px-4 py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-xs font-medium text-rose-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        </div>

        {/* Account Type & Bridge Mode Selectors */}
        <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-5">
            <div className="text-xs text-slate-400 mb-2">ประเภทบัญชี (Account Mode)</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => handleAccountSwitch("demo")}
                className={`py-2 px-2 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  accountType === "demo"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Demo (${connection.demoBalance.toFixed(2)})
              </button>
              <button
                type="button"
                onClick={() => handleAccountSwitch("real")}
                className={`py-2 px-2 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  accountType === "real"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Real (${connection.realBalance.toFixed(2)})
              </button>
            </div>
          </div>

          <div className="xl:col-span-7">
            <div className="text-xs text-slate-400 mb-2">โหมดการทำงานของ Bridge</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => handleModeSwitch("live")}
                className={`py-2 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors disabled:opacity-60 ${
                  mode === "live"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Live WebSocket (SSID)
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => handleModeSwitch("mock")}
                className={`py-2 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors disabled:opacity-60 ${
                  mode === "mock"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Mock Simulation Mode
              </button>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
              feedback.ok
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-rose-500/10 border-rose-500/30 text-rose-300"
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Connection Form: Live WebSocket / Mock Simulation */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-6 space-y-5">
        <form onSubmit={handleConnectSsid} className="space-y-4">
          {mode === "live" && (
            <div>
              <label htmlFor="po-ws-url" className="block text-xs font-medium text-slate-300 mb-1.5">
                Pocket Option WebSocket Server Endpoint
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <select
                  value={WS_ENDPOINT_PRESETS.some((p) => p.url === wsUrl) ? wsUrl : "custom"}
                  onChange={(e) => {
                    if (e.target.value !== "custom") setWsUrl(e.target.value);
                  }}
                  className="px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-blue-500"
                >
                  {WS_ENDPOINT_PRESETS.map((preset) => (
                    <option key={preset.url} value={preset.url}>
                      {preset.label}
                    </option>
                  ))}
                  <option value="custom">กำหนด URL เอง (Custom wss://)</option>
                </select>

                <input
                  id="po-ws-url"
                  type="text"
                  value={wsUrl}
                  onChange={(e) => setWsUrl(e.target.value)}
                  placeholder="wss://events-po.com/socket.io/?EIO=4&transport=websocket"
                  className="px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="po-ssid" className="block text-xs font-medium text-slate-300 mb-1.5">
              {mode === "mock"
                ? "Session Token จำลอง (เว้นว่างได้)"
                : "Pocket Option Session ID (SSID)"}
            </label>
            <textarea
              id="po-ssid"
              rows={3}
              value={ssidInput}
              onChange={(e) => setSsidInput(e.target.value)}
              placeholder={
                mode === "mock"
                  ? "เว้นว่างได้ใน Mock Mode เพื่อเชื่อมต่อและทดสอบกลยุทธ์ทันที"
                  : 'วางสตริง 42["auth",{"session":"...","isDemo":1,"uid":...,"platform":2}] จาก DevTools > Network > WS'
              }
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-400 space-y-1.5 leading-relaxed">
            <div className="text-slate-200 font-medium flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-blue-400" />
              <span>วิธีดึงค่า SSID & ระบบ Standalone Keep-Alive</span>
            </div>
            <p>
              1. เปิดเว็บ Pocket Option บนเบราว์เซอร์ (บนเครื่องหรือมือถือ) → กด{" "}
              <code className="font-mono text-slate-300">F12</code> → แท็บ{" "}
              <strong className="text-slate-200">Network</strong> → กรอง{" "}
              <strong className="text-slate-200">WS</strong> → รีเฟรชหน้าเว็บ → คัดลอกเฟรม{" "}
              <code className="font-mono text-slate-300">42["auth",&#123;...&#125;]</code>
            </p>
            <p>
              2. โหมด Live WebSocket รองรับการตอบกลับ Ping อัตโนมัติทั้ง Engine.IO (
              <code className="font-mono text-slate-300">2</code> →{" "}
              <code className="font-mono text-slate-300">3</code>), Socket.IO (
              <code className="font-mono text-slate-300">42["ping-server"]</code> →{" "}
              <code className="font-mono text-slate-300">42["pong-server"]</code>) และ{" "}
              <code className="font-mono text-slate-300">42["ps"]</code> ทุก 20 วินาที
            </p>
          </div>

          <button
            type="submit"
            disabled={busy !== null}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 cursor-pointer"
          >
            <Wifi className="w-4 h-4" />
            <span>
              {busy === "connect"
                ? "กำลังเชื่อมต่อ..."
                : mode === "mock"
                ? "เชื่อมต่อ (Mock Simulation)"
                : "เชื่อมต่อ Live WebSocket ด้วย SSID"}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};

/**
 * ============================================================================
 * Pocket Option Bridge Service (`services/pocketOptionBridge.js`)
 * ============================================================================
 *
 * โมดูลเชื่อมต่อ Pocket Option แบบ Lightweight (ไร้ Playwright/Puppeteer)
 * รองรับ 2 โหมดการทำงานเพื่อใช้ทรัพยากรบน VPS น้อยที่สุด:
 *   1) Live WebSocket Mode ("live") - เชื่อมต่อ Socket.IO (EIO=4) ด้วย SSID จริง
 *      พร้อมตอบกลับ `2` -> `3` และ `42["ping-server"]` -> `42["pong-server"]` อัตโนมัติ
 *   2) Mock Simulation Mode ("mock") - จำลองแท่งเทียน M1, ราคาเรียลไทม์,
 *      การออกออเดอร์ และผลแพ้/ชนะ สำหรับทดสอบกลยุทธ์และ Money Management
 * ============================================================================
 */

import { EventEmitter } from "events";
import WebSocket from "ws";

const DEFAULT_ASSETS = [
  { id: "EURUSD", symbol: "EUR/USD", label: "EUR/USD", isOtc: false, payout: 92, digits: 5, basePrice: 1.08450, vol: 0.00018 },
  { id: "GBPUSD", symbol: "GBP/USD", label: "GBP/USD", isOtc: false, payout: 89, digits: 5, basePrice: 1.27120, vol: 0.00022 },
  { id: "XAUUSD", symbol: "XAU/USD", label: "XAU/USD (Gold)", isOtc: false, payout: 86, digits: 2, basePrice: 2642.50, vol: 0.45 },
  { id: "USDJPY", symbol: "USD/JPY", label: "USD/JPY", isOtc: false, payout: 84, digits: 3, basePrice: 154.320, vol: 0.025 },
  { id: "EURUSD_otc", symbol: "EUR/USD OTC", label: "EUR/USD (OTC)", isOtc: true, payout: 92, digits: 5, basePrice: 1.08610, vol: 0.00020 },
  { id: "GBPUSD_otc", symbol: "GBP/USD OTC", label: "GBP/USD (OTC)", isOtc: true, payout: 90, digits: 5, basePrice: 1.27340, vol: 0.00024 },
  { id: "AUDCAD_otc", symbol: "AUD/CAD OTC", label: "AUD/CAD (OTC)", isOtc: true, payout: 88, digits: 5, basePrice: 0.90820, vol: 0.00017 },
  { id: "USDCHF_otc", symbol: "USD/CHF OTC", label: "USD/CHF (OTC)", isOtc: true, payout: 74, digits: 5, basePrice: 0.88140, vol: 0.00016 },
];

function roundToDigits(value, digits) {
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

/**
 * Generates initial 240 M1 candles so EMA 50/200, Bollinger Bands (20,2),
 * and RSI (7/14) immediately stabilize on boot.
 */
function generateInitialCandles(assetDef, count = 240) {
  const nowSec = Math.floor(Date.now() / 1000);
  const currentMinuteEpoch = nowSec - (nowSec % 60);
  const candles = [];

  let price = assetDef.basePrice;
  const startEpoch = currentMinuteEpoch - (count - 1) * 60;

  for (let i = 0; i < count; i++) {
    const epoch = startEpoch + i * 60;
    const open = roundToDigits(price, assetDef.digits);
    const drift = Math.sin(i / 28) * assetDef.vol * 0.45 + assetDef.vol * 0.12;
    const change = drift + (Math.random() - 0.5) * assetDef.vol * 1.8;
    const close = roundToDigits(open + change, assetDef.digits);
    const wickUp = Math.random() * assetDef.vol * 0.85;
    const wickDown = Math.random() * assetDef.vol * 0.85;
    const high = roundToDigits(Math.max(open, close) + wickUp, assetDef.digits);
    const low = roundToDigits(Math.min(open, close) - wickDown, assetDef.digits);

    candles.push({
      epoch,
      open,
      high,
      low,
      close,
      volume: Math.floor(40 + Math.random() * 140),
    });
    price = close;
  }

  return candles;
}

export class PocketOptionBridge extends EventEmitter {
  constructor(options = {}) {
    super();
    this.mode = options.mode === "live" ? "live" : "mock";
    this.wsUrl =
      options.wsUrl ||
      process.env.POCKET_OPTION_WS_URL ||
      "wss://events-po.com/socket.io/?EIO=4&transport=websocket";

    this.status = "disconnected"; // disconnected | connecting | connected | error
    this.accountType = "demo"; // demo | real
    this.ssid = "";
    this.credentials = null; // Kept in memory only: { email, password }
    this.activeAssetId = "EURUSD_otc";
    this.lastTestedAt = null;
    this.lastLatencyMs = null;
    this.lastError = null;

    // Account balances
    this.demoBalance = 100.0;
    this.realBalance = 100.0;

    // Live WebSocket internals
    this.socket = null;
    this.pingInterval = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.manualDisconnect = false;
    this.authRejected = false;
    this.lastPingSentAt = null;
    this.pendingBinaryEvent = null;
    this.requestCounter = 1;
    this.tickTimer = null;
    this.pendingOrders = new Map();
    this.forcedNextPullback = null; // { assetId, direction } for instant testing in Mock Mode

    // Initialize asset states & M1 candle buffers
    this.assets = new Map();
    this.candlesByAsset = new Map();

    for (const def of DEFAULT_ASSETS) {
      const history = generateInitialCandles(def, 240);
      const lastCandle = history[history.length - 1];
      this.candlesByAsset.set(def.id, history);
      this.assets.set(def.id, {
        id: def.id,
        symbol: def.symbol,
        label: def.label,
        isOtc: def.isOtc,
        payout: def.payout,
        digits: def.digits,
        vol: def.vol,
        price: lastCandle.close,
      });
    }

    // Start the 1-second M1 candle clock loop
    this.startMarketClock();
  }

  getActiveBalance() {
    return this.accountType === "demo" ? this.demoBalance : this.realBalance;
  }

  setBalance(accountType, amount) {
    const clean = Math.round(amount * 100) / 100;
    if (accountType === "demo") this.demoBalance = clean;
    else this.realBalance = clean;
  }

  getAssetsSnapshot() {
    return Array.from(this.assets.values()).map(({ vol, ...rest }) => rest);
  }

  getCandles(assetId) {
    return this.candlesByAsset.get(assetId) || [];
  }

  getConnectionState() {
    return {
      status: this.status,
      mode: this.mode,
      wsUrl: this.wsUrl,
      accountType: this.accountType,
      hasSsid: Boolean(this.ssid && this.ssid.trim().length > 0),
      ssidPreview: this.ssid
        ? `${this.ssid.slice(0, 12)}...${this.ssid.slice(-6)}`
        : null,
      hasCredentials: Boolean(this.credentials?.email),
      emailPreview: this.credentials?.email
        ? this.maskEmail(this.credentials.email)
        : null,
      lastTestedAt: this.lastTestedAt,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      demoBalance: this.demoBalance,
      realBalance: this.realBalance,
    };
  }

  validateWsUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return null;
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== "wss:") {
        throw new Error("WebSocket URL ต้องขึ้นต้นด้วย wss:// เท่านั้น");
      }
      const host = parsed.hostname.toLowerCase();
      const allowed =
        host === "po.market" ||
        host.endsWith(".po.market") ||
        host === "events-po.com" ||
        host.endsWith(".events-po.com") ||
        host === "pocketoption.com" ||
        host.endsWith(".pocketoption.com");
      if (!allowed) {
        throw new Error(
          "อนุญาตเฉพาะโดเมนของ Pocket Option (*.po.market, events-po.com, *.pocketoption.com)"
        );
      }
      return parsed.toString();
    } catch (err) {
      throw new Error(err.message || "รูปแบบ WebSocket URL ไม่ถูกต้อง");
    }
  }

  maskEmail(email) {
    const [local, domain] = String(email).split("@");
    if (!domain) return "***";
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }

  setAccountType(accountType) {
    this.accountType = accountType === "real" ? "real" : "demo";
    this.emit("log", {
      level: "info",
      category: "BRIDGE",
      message: `สลับประเภทบัญชีเป็น ${this.accountType.toUpperCase()} (Balance: $${this.getActiveBalance().toFixed(2)})`,
    });
    if (this.mode === "live" && this.status === "connected" && this.ssid) {
      this.sendLiveAuthFrame();
    }
    return this.getConnectionState();
  }

  setActiveAsset(assetId) {
    if (!this.assets.has(assetId)) return;
    this.activeAssetId = assetId;

    if (this.mode === "live" && this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(
        `42["changeSymbol",{"asset":"${assetId}","period":60}]`
      );
    }
  }

  setMockPayout(assetId, payoutPercent) {
    const asset = this.assets.get(assetId);
    if (!asset) return null;
    const clamped = Math.max(10, Math.min(99, Math.round(payoutPercent)));
    asset.payout = clamped;
    this.emit("log", {
      level: clamped < 80 ? "warn" : "info",
      category: "BRIDGE",
      message: `อัปเดต Payout ของ ${asset.symbol} เป็น ${clamped}%`,
    });
    return { ...asset };
  }

  /**
   * Switch Bridge Mode ("live" | "mock") immediately from UI or API.
   */
  async setMode(nextMode, options = {}) {
    const normalized = nextMode === "live" ? "live" : "mock";
    const incomingSsid = typeof options.ssid === "string" ? options.ssid.trim() : "";
    if (incomingSsid) {
      this.ssid = incomingSsid;
    }
    if (options.accountType === "real" || options.accountType === "demo") {
      this.accountType = options.accountType;
    }
    if (options.wsUrl) {
      this.wsUrl = this.validateWsUrl(options.wsUrl);
    }

    if (normalized === "mock") {
      this.manualDisconnect = true;
      this.clearReconnectTimer();
      this.stopHeartbeat();
      if (this.socket) {
        try {
          this.socket.close();
        } catch {}
        this.socket = null;
      }
      this.mode = "mock";
      this.status = "disconnected";
      this.lastError = null;
      this.emit("log", {
        level: "info",
        category: "BRIDGE",
        message: "สลับโหมด Bridge เป็น Mock Simulation Mode แล้ว",
      });
      this.emit("connectionChanged", this.getConnectionState());
      return this.getConnectionState();
    }

    // Switching to LIVE WEBSOCKET
    this.mode = "live";
    this.manualDisconnect = false;
    this.authRejected = false;
    this.lastError = null;
    this.emit("log", {
      level: "info",
      category: "BRIDGE",
      message: `สลับโหมด Bridge เป็น Live WebSocket · Target: ${this.wsUrl}`,
    });

    if (this.ssid && !this.ssid.includes("mock_po_session_")) {
      return this.connectLiveWebSocket();
    }

    if (this.ssid.includes("mock_po_session_")) {
      this.ssid = "";
    }
    this.status = "disconnected";
    this.emit("connectionChanged", this.getConnectionState());
    return this.getConnectionState();
  }

  /**
   * Connect to Pocket Option (Live WebSocket or Mock Simulation)
   */
  async connect({ ssid, accountType = "demo", mode, wsUrl }) {
    if (mode === "mock" || mode === "live") {
      this.mode = mode;
    }
    this.accountType = accountType === "real" ? "real" : "demo";
    if (typeof ssid === "string" && ssid.trim()) {
      this.ssid = ssid.trim();
    }
    if (wsUrl) {
      this.wsUrl = this.validateWsUrl(wsUrl);
    }

    this.manualDisconnect = false;
    this.authRejected = false;
    this.clearReconnectTimer();
    this.lastError = null;

    if (this.mode === "mock") {
      this.stopHeartbeat();
      if (this.socket) {
        try {
          this.socket.terminate();
        } catch {}
        this.socket = null;
      }
      this.status = "connecting";
      this.emit("connectionChanged", this.getConnectionState());

      await new Promise((r) => setTimeout(r, 200));
      if (!this.ssid) {
        this.ssid = `42["auth",{"session":"mock_po_session_${Date.now().toString(36)}","isDemo":${this.accountType === "demo" ? 1 : 0},"uid":1048291,"platform":2}]`;
      }
      this.status = "connected";
      this.lastTestedAt = Date.now();
      this.lastLatencyMs = Math.floor(18 + Math.random() * 24);
      this.emit("log", {
        level: "info",
        category: "BRIDGE",
        message: `เชื่อมต่อ Pocket Option (Mock Simulation Mode) สำเร็จ · บัญชี ${this.accountType.toUpperCase()} · Latency ${this.lastLatencyMs}ms`,
      });
      this.emit("connectionChanged", this.getConnectionState());
      return this.getConnectionState();
    }

    // LIVE MODE: Connect to Pocket Option Unofficial Socket.IO WebSocket
    if (!this.ssid || this.ssid.includes("mock_po_session_")) {
      this.status = "error";
      this.lastError = "กรุณาระบุค่า SSID จริงของ Pocket Option ก่อนเชื่อมต่อ Live WebSocket";
      this.emit("connectionChanged", this.getConnectionState());
      throw new Error(this.lastError);
    }

    return this.connectLiveWebSocket();
  }

  startHeartbeat() {
    this.stopHeartbeat();
    // ใน Engine.IO v4 (EIO=4) เซิร์ฟเวอร์จะเป็นผู้ส่ง "2" / 42["ping-server"] และ Client ตอบกลับทันที
    // พร้อมส่ง Socket.IO keep-alive ของ Pocket Option (42["ps"]) ร่วมกับ WebSocket Control Ping ทุกๆ 20 วินาที
    this.pingInterval = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.lastPingSentAt = Date.now();
          this.socket.send('42["ps"]');
          if (typeof this.socket.ping === "function") {
            this.socket.ping();
          }
        } catch (err) {
          this.emit("log", {
            level: "warn",
            category: "BRIDGE",
            message: `ส่ง Keep-Alive ไม่สำเร็จ: ${err.message}`,
          });
        }
      }
    }, 20000);
  }

  stopHeartbeat() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  scheduleLiveReconnect(reasonText) {
    if (this.mode !== "live" || this.manualDisconnect || this.authRejected || !this.ssid) {
      return;
    }
    if (this.reconnectTimer) return;

    this.reconnectAttempts += 1;
    const delayMs = Math.min(30000, 2000 * Math.pow(1.6, Math.min(this.reconnectAttempts - 1, 5)));
    const delaySec = (delayMs / 1000).toFixed(1);

    this.emit("log", {
      level: "warn",
      category: "BRIDGE",
      message: `เตรียมเชื่อมต่อ Live WebSocket ใหม่อัตโนมัติใน ${delaySec} วินาที (ครั้งที่ ${this.reconnectAttempts}) · ${reasonText}`,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.mode === "live" && !this.manualDisconnect && !this.authRejected && this.ssid) {
        this.connectLiveWebSocket().catch(() => {});
      }
    }, delayMs);
  }

  /**
   * ตอบกลับ Ping จากเซิร์ฟเวอร์ Pocket Option อัตโนมัติ
   * - Engine.IO v4 "2" -> "3"
   * - Socket.IO 42["ping-server"] -> 42["pong-server"]
   */
  sendPongServer(ws) {
    const target = ws || this.socket;
    if (target && target.readyState === WebSocket.OPEN) {
      target.send('42["pong-server"]');
      this.lastTestedAt = Date.now();
    }
  }

  /**
   * ==========================================================================
   * [LIVE WEBSOCKET API] เชื่อมต่อ Pocket Option Socket.IO (EIO=4)
   * ==========================================================================
   * 1. เปิด WebSocket ไปที่ wsUrl พร้อม Header Origin: https://pocketoption.com
   * 2. เมื่อได้รับ packet ขึ้นต้นด้วย "0" -> ส่ง "40" เพื่อเชื่อม Socket.IO namespace
   * 3. เมื่อได้รับ packet ขึ้นต้นด้วย "40" -> ส่ง SSID Auth Frame (42["auth",...]) ทันที
   * 4. จัดการ Ping/Pong อัตโนมัติ:
   *    - รับ "2" -> ตอบ "3" ทันที
   *    - รับ 42["ping-server"] -> ตอบ 42["pong-server"] ทันที
   *    - ส่ง 42["ps"] + WebSocket Control Ping ทุกๆ 20 วินาทีผ่าน startHeartbeat()
   * 5. Auto-Reconnect เมื่อหลุดชั่วคราวโดยอัตโนมัติ (ยกเว้นกด Disconnect เอง หรือ SSID ไม่ถูกต้อง)
   */
  connectLiveWebSocket() {
    return new Promise((resolve, reject) => {
      this.stopHeartbeat();
      this.clearReconnectTimer();
      if (this.socket) {
        try {
          this.socket.terminate();
        } catch {}
        this.socket = null;
      }

      this.pendingBinaryEvent = null;
      this.status = "connecting";
      this.emit("connectionChanged", this.getConnectionState());

      const connectStart = Date.now();
      let settled = false;

      try {
        const ws = new WebSocket(this.wsUrl, {
          perMessageDeflate: false,
          handshakeTimeout: 15000,
          headers: {
            Origin: "https://pocketoption.com",
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
          },
        });
        this.socket = ws;

        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.stopHeartbeat();
            this.status = "error";
            this.lastError = `Live WebSocket handshake timeout (${this.wsUrl}) — ตรวจสอบ SSID หรือลองสลับ Server Endpoint`;
            this.emit("log", {
              level: "error",
              category: "BRIDGE",
              message: this.lastError,
            });
            this.emit("connectionChanged", this.getConnectionState());
            try {
              ws.terminate();
            } catch {}
            reject(new Error(this.lastError));
          }
        }, 15000);

        ws.on("open", () => {
          this.emit("log", {
            level: "info",
            category: "BRIDGE",
            message: `เปิด Socket ไปยัง ${this.wsUrl} สำเร็จ กำลัง Handshake (EIO=4)...`,
          });
          this.startHeartbeat();
        });

        ws.on("pong", () => {
          if (this.lastPingSentAt) {
            this.lastLatencyMs = Date.now() - this.lastPingSentAt;
            this.lastTestedAt = Date.now();
          }
        });

        ws.on("message", (raw, isBinary) => {
          // กรณี Socket.IO ส่ง Binary Payload ตามหลัง 451-["eventName",{"_placeholder":true,"num":0}]
          if (isBinary || Buffer.isBuffer(raw)) {
            const textPayload = raw.toString("utf8");
            if (textPayload.startsWith("{") || textPayload.startsWith("[")) {
              try {
                const parsedData = JSON.parse(textPayload);
                const eventName = this.pendingBinaryEvent || "binaryData";
                this.pendingBinaryEvent = null;
                this.handleLiveSocketEvent(
                  eventName,
                  parsedData,
                  () => {
                    if (!settled) {
                      settled = true;
                      clearTimeout(timeout);
                      this.markLiveConnected(connectStart, ws);
                      resolve(this.getConnectionState());
                    }
                  },
                  ws
                );
                return;
              } catch {
                this.pendingBinaryEvent = null;
              }
            }
          }

          const msg = raw.toString("utf8");

          // Engine.IO v4 Ping ("2") จากเซิร์ฟเวอร์ -> ตอบกลับ Pong ("3") ทันที
          if (msg === "2") {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send("3");
            }
            this.lastTestedAt = Date.now();
            return;
          }

          // Engine.IO Pong ("3")
          if (msg === "3") {
            if (this.lastPingSentAt) {
              this.lastLatencyMs = Date.now() - this.lastPingSentAt;
              this.lastTestedAt = Date.now();
            }
            return;
          }

          // Pocket Option Ping-Server ระดับ Socket.IO -> ตอบกลับ 42["pong-server"] ทันที
          if (msg === '42["ping-server"]' || msg.startsWith('42["ping-server"')) {
            this.sendPongServer(ws);
            return;
          }

          // Engine.IO Handshake Open ("0{...}") -> ส่ง "40" เพื่อเข้าสู่ Socket.IO Namespace
          if (msg.startsWith("0")) {
            try {
              const info = JSON.parse(msg.slice(1));
              this.emit("log", {
                level: "info",
                category: "BRIDGE",
                message: `EIO=4 Open (pingInterval=${info.pingInterval || 25000}ms, pingTimeout=${info.pingTimeout || 20000}ms) -> ส่ง 40`,
              });
            } catch {}
            if (ws.readyState === WebSocket.OPEN) {
              ws.send("40");
            }
            return;
          }

          // Socket.IO Namespace Connected ("40" หรือ "40{...}") -> ส่ง SSID ทันที
          if (msg.startsWith("40")) {
            this.sendLiveAuthFrame();
            return;
          }

          // Socket.IO Connect Error ("44{...}")
          if (msg.startsWith("44")) {
            this.emit("log", {
              level: "error",
              category: "BRIDGE",
              message: `Socket.IO Namespace Error: ${msg}`,
            });
            return;
          }

          // Socket.IO Binary Event Header ("451-[eventName, ...]")
          if (msg.startsWith("451-")) {
            try {
              const headerArr = JSON.parse(msg.slice(4));
              if (Array.isArray(headerArr) && typeof headerArr[0] === "string") {
                if (headerArr[0] === "ping-server") {
                  this.sendPongServer(ws);
                } else {
                  this.pendingBinaryEvent = headerArr[0];
                }
              }
            } catch {}
            return;
          }

          // Socket.IO Standard Event ("42[eventName, eventData]")
          if (msg.startsWith("42")) {
            try {
              const payload = JSON.parse(msg.slice(2));
              if (!Array.isArray(payload) || payload.length === 0) return;
              const eventName = payload[0];
              const eventData = payload[1];

              this.handleLiveSocketEvent(
                eventName,
                eventData,
                () => {
                  if (!settled) {
                    settled = true;
                    clearTimeout(timeout);
                    this.markLiveConnected(connectStart, ws);
                    resolve(this.getConnectionState());
                  }
                },
                ws
              );
            } catch {
              // Ignore malformed JSON frames
            }
          }
        });

        ws.on("error", (err) => {
          this.stopHeartbeat();
          this.lastError = `Live WebSocket error: ${err.message}`;
          this.status = "error";
          this.emit("log", {
            level: "error",
            category: "BRIDGE",
            message: this.lastError,
          });
          this.emit("connectionChanged", this.getConnectionState());
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(err);
          }
        });

        ws.on("close", (code, reasonBuf) => {
          this.stopHeartbeat();
          const reasonText = reasonBuf ? reasonBuf.toString("utf8") : "";
          const wasConnected = this.status === "connected";
          this.status = "disconnected";
          this.emit("connectionChanged", this.getConnectionState());

          const closeDetail = `code ${code}${reasonText ? ` (${reasonText})` : ""}`;
          if (wasConnected || !this.manualDisconnect) {
            this.emit("log", {
              level: "warn",
              category: "BRIDGE",
              message: `Live WebSocket ตัดการเชื่อมต่อ (${closeDetail})`,
            });
          }

          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(new Error(`Live WebSocket closed (${closeDetail})`));
          } else {
            this.scheduleLiveReconnect(closeDetail);
          }
        });
      } catch (err) {
        this.stopHeartbeat();
        this.status = "error";
        this.lastError = err.message;
        reject(err);
      }
    });
  }

  markLiveConnected(connectStart, ws) {
    this.reconnectAttempts = 0;
    this.status = "connected";
    this.lastTestedAt = Date.now();
    this.lastLatencyMs = Date.now() - connectStart;
    this.lastError = null;
    this.emit("log", {
      level: "info",
      category: "BRIDGE",
      message: `Live Pocket Option WebSocket Auth สำเร็จ (${this.lastLatencyMs}ms) · บัญชี ${this.accountType.toUpperCase()}`,
    });
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(`42["changeSymbol",{"asset":"${this.activeAssetId}","period":60}]`);
    }
    this.emit("connectionChanged", this.getConnectionState());
  }

  handleLiveSocketEvent(eventName, eventData, onAuthSuccess, ws) {
    // 0) Server application-level ping
    if (eventName === "ping-server") {
      this.sendPongServer(ws);
      return;
    }

    // 1) Auth confirmation & user profile/balance
    if (eventName === "successauth" || eventName === "auth") {
      this.extractAndApplyBalance(eventData);
      if (typeof onAuthSuccess === "function") onAuthSuccess();
      return;
    }

    if (eventName === "notauthorized" || eventName === "authError") {
      this.authRejected = true;
      this.lastError = "SSID ไม่ถูกต้องหรือหมดอายุ เซิร์ฟเวอร์ปฏิเสธการเชื่อมต่อ (notauthorized)";
      this.status = "error";
      this.emit("log", {
        level: "error",
        category: "BRIDGE",
        message: this.lastError,
      });
      this.emit("connectionChanged", this.getConnectionState());
      return;
    }

    // 2) Real-time balance updates from Pocket Option
    if (
      eventName === "updateBalance" ||
      eventName === "balances" ||
      eventName === "profile" ||
      eventName === "s_balance"
    ) {
      this.extractAndApplyBalance(eventData);
      if (typeof onAuthSuccess === "function") onAuthSuccess();
      return;
    }

    // 3) Live candle history & streaming ticks
    if (eventName === "history" && eventData) {
      this.handleLiveHistory(eventData);
      if (typeof onAuthSuccess === "function") onAuthSuccess();
      return;
    }

    if (eventName === "updateStream" && Array.isArray(eventData)) {
      const items = Array.isArray(eventData[0]) ? eventData : [eventData];
      for (const tick of items) {
        if (Array.isArray(tick) && tick.length >= 3) {
          this.applyExternalPriceTick(tick[0], Number(tick[2]), Number(tick[1]));
        }
      }
      if (typeof onAuthSuccess === "function") onAuthSuccess();
      return;
    }

    // 4) Live asset payouts
    if (eventName === "updateAssets" && Array.isArray(eventData)) {
      this.handleLiveAssetsUpdate(eventData);
      if (typeof onAuthSuccess === "function") onAuthSuccess();
      return;
    }

    // 5) Order open confirmation & close settlement
    if (eventName === "successopenOrder") {
      this.handleLiveOrderOpened(eventData);
      return;
    }

    if (eventName === "failopenOrder") {
      this.handleLiveOrderFailed(eventData);
      return;
    }

    if (eventName === "successcloseOrder") {
      this.handleLiveOrderSettlement(eventData);
    }
  }

  extractAndApplyBalance(data) {
    if (!data) return;

    const applyEntry = (entry) => {
      if (!entry || typeof entry !== "object") return false;
      let changed = false;

      if (typeof entry.demoBalance === "number") {
        this.setBalance("demo", entry.demoBalance);
        changed = true;
      }
      if (typeof entry.realBalance === "number") {
        this.setBalance("real", entry.realBalance);
        changed = true;
      }

      if (typeof entry.balance === "number") {
        const isDemo =
          entry.isDemo === 1 || entry.isDemo === true
            ? true
            : entry.isDemo === 0 || entry.isDemo === false
            ? false
            : this.accountType === "demo";
        this.setBalance(isDemo ? "demo" : "real", entry.balance);
        if (entry.isDemo === 1 || entry.isDemo === 0 || typeof entry.isDemo === "boolean") {
          this.accountType = isDemo ? "demo" : "real";
        }
        changed = true;
      }
      return changed;
    };

    let updated = false;
    if (Array.isArray(data)) {
      for (const item of data) {
        if (applyEntry(item)) updated = true;
      }
    } else if (typeof data === "object") {
      updated = applyEntry(data);
    }

    if (updated) {
      this.emit("log", {
        level: "info",
        category: "BRIDGE",
        message: `ซิงค์ยอดเงินจริงจาก Pocket Option: ${this.accountType.toUpperCase()} $${this.getActiveBalance().toFixed(2)}`,
      });
      this.emit("balanceUpdated", {
        accountType: this.accountType,
        demoBalance: this.demoBalance,
        realBalance: this.realBalance,
      });
      this.emit("connectionChanged", this.getConnectionState());
    }
  }

  handleLiveHistory(data) {
    const assetId = data.asset || this.activeAssetId;
    const rawCandles = Array.isArray(data.candles)
      ? data.candles
      : Array.isArray(data.history)
      ? data.history
      : [];
    const asset = this.assets.get(assetId);
    if (!asset || rawCandles.length === 0) return;

    const parsed = [];
    for (const c of rawCandles) {
      if (Array.isArray(c) && c.length >= 5) {
        const ts = Number(c[0]);
        parsed.push({
          epoch: ts - (ts % 60),
          open: roundToDigits(Number(c[1]), asset.digits),
          close: roundToDigits(Number(c[2]), asset.digits),
          high: roundToDigits(Number(c[3]), asset.digits),
          low: roundToDigits(Number(c[4]), asset.digits),
          volume: 100,
        });
      } else if (c && typeof c === "object" && typeof c.open === "number") {
        const ts = Number(c.time || c.epoch || Math.floor(Date.now() / 1000));
        parsed.push({
          epoch: ts - (ts % 60),
          open: roundToDigits(Number(c.open), asset.digits),
          close: roundToDigits(Number(c.close), asset.digits),
          high: roundToDigits(Number(c.high), asset.digits),
          low: roundToDigits(Number(c.low), asset.digits),
          volume: Number(c.volume || 100),
        });
      }
    }

    if (parsed.length > 0) {
      parsed.sort((a, b) => a.epoch - b.epoch);
      this.candlesByAsset.set(assetId, parsed.slice(-300));
      asset.price = parsed[parsed.length - 1].close;
      this.emit("tick", {
        assetId,
        price: asset.price,
        epoch: parsed[parsed.length - 1].epoch,
      });
    }
  }

  handleLiveAssetsUpdate(rawAssets) {
    for (const item of rawAssets) {
      if (Array.isArray(item) && item.length >= 6) {
        const id = String(item[1] || item[0]);
        const payout = Number(item[5]);
        const existing = this.assets.get(id);
        if (existing && Number.isFinite(payout) && payout > 0) {
          existing.payout = Math.round(payout);
        }
      } else if (item && typeof item === "object" && item.asset) {
        const existing = this.assets.get(item.asset);
        if (existing && typeof item.payout === "number") {
          existing.payout = Math.round(item.payout);
        }
      }
    }
  }

  sendLiveAuthFrame() {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    const isDemoFlag = this.accountType === "demo" ? 1 : 0;
    const trimmed = this.ssid.trim();

    if (trimmed.startsWith('42["auth"')) {
      try {
        const parsed = JSON.parse(trimmed.slice(2));
        if (parsed[1] && typeof parsed[1] === "object") {
          parsed[1].isDemo = isDemoFlag;
        }
        this.socket.send(`42${JSON.stringify(parsed)}`);
        return;
      } catch {
        this.socket.send(trimmed);
        return;
      }
    }

    if (trimmed.startsWith("{")) {
      try {
        const obj = JSON.parse(trimmed);
        obj.isDemo = isDemoFlag;
        this.socket.send(`42["auth",${JSON.stringify(obj)}]`);
        return;
      } catch {}
    }

    const authPayload = {
      session: trimmed,
      isDemo: isDemoFlag,
      uid: 0,
      platform: 2,
    };
    this.socket.send(`42["auth",${JSON.stringify(authPayload)}]`);
  }

  async disconnect() {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.stopHeartbeat();
    if (this.socket) {
      try {
        this.socket.close();
      } catch {}
      this.socket = null;
    }
    this.status = "disconnected";
    this.lastError = null;
    this.emit("log", {
      level: "info",
      category: "BRIDGE",
      message: "ตัดการเชื่อมต่อ Pocket Option Bridge แล้ว",
    });
    this.emit("connectionChanged", this.getConnectionState());
    return this.getConnectionState();
  }

  async testConnection() {
    const start = Date.now();
    this.lastTestedAt = start;

    if (this.mode === "mock") {
      await new Promise((r) => setTimeout(r, 150));
      if (this.status !== "connected") {
        return {
          ok: false,
          status: this.status,
          latencyMs: null,
          message: "ยังไม่ได้เชื่อมต่อ (กดปุ่ม Connect เพื่อเริ่ม Mock Simulation)",
        };
      }
      this.lastLatencyMs = Math.floor(15 + Math.random() * 25);
      return {
        ok: true,
        status: "connected",
        latencyMs: this.lastLatencyMs,
        mode: this.mode,
        accountType: this.accountType,
        balance: this.getActiveBalance(),
        message: `Connected (Mock Simulation) · Latency ${this.lastLatencyMs}ms`,
      };
    }

    const isOpen = Boolean(
      this.socket && this.socket.readyState === WebSocket.OPEN && this.status === "connected"
    );
    if (isOpen) {
      try {
        this.lastPingSentAt = Date.now();
        this.socket.send('42["ps"]');
        if (typeof this.socket.ping === "function") {
          this.socket.ping();
        }
      } catch {}
      this.lastLatencyMs = this.lastLatencyMs ?? (Date.now() - start);
      return {
        ok: true,
        status: "connected",
        latencyMs: this.lastLatencyMs,
        mode: this.mode,
        accountType: this.accountType,
        balance: this.getActiveBalance(),
        message: `Live WebSocket Connected (${this.lastLatencyMs}ms · ${this.wsUrl})`,
      };
    }

    return {
      ok: false,
      status: this.status,
      latencyMs: null,
      mode: this.mode,
      message: this.lastError || "Live WebSocket ยังไม่ได้เชื่อมต่อ",
    };
  }

  /**
   * ฟังก์ชันหลักสำหรับเปิดออเดอร์ (รองรับ Live WebSocket และ Mock Simulation)
   */
  async placeTrade(asset, amount, direction, duration = 60, reason = "") {
    if (this.status !== "connected") {
      throw new Error("ไม่สามารถส่งออเดอร์ได้: ยังไม่ได้เชื่อมต่อ Pocket Option");
    }

    const assetObj = this.assets.get(asset);
    if (!assetObj) {
      throw new Error(`ไม่พบคู่เงิน ${asset}`);
    }

    const cleanAmount = Math.round(Number(amount) * 100) / 100;
    const currentBalance = this.getActiveBalance();
    if (cleanAmount > currentBalance) {
      throw new Error(
        `ยอดเงินไม่พอ ($${currentBalance.toFixed(2)} < $${cleanAmount.toFixed(2)})`
      );
    }

    const normalizedDirection = String(direction).toUpperCase() === "PUT" ? "PUT" : "CALL";
    const action = normalizedDirection.toLowerCase(); // "call" | "put"
    const durationSec = Math.max(30, Math.round(Number(duration) || 60));
    const expirationMinutes = Math.max(1, Math.round(durationSec / 60));
    const requestId = Math.floor(Date.now() / 1000) * 100 + (this.requestCounter++ % 100);

    const orderId = `PO-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`;

    const entryPrice = assetObj.price;
    const openedAt = Date.now();
    const durationMs = durationSec * 1000;
    const preTradeBalance = currentBalance;

    if (this.mode === "live") {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
        throw new Error("Live WebSocket ไม่พร้อมส่งคำสั่ง กรุณาตรวจสอบการเชื่อมต่อ");
      }

      const isDemoFlag = this.accountType === "demo" ? 1 : 0;
      const orderPayload = {
        asset: assetObj.id,
        amount: cleanAmount,
        action,
        isDemo: isDemoFlag,
        requestId,
        optionType: 100,
        time: durationSec,
      };
      this.socket.send(`42["openOrder",${JSON.stringify(orderPayload)}]`);
      this.emit("log", {
        level: "trade",
        category: "ORDER",
        message: `[LIVE WS] ส่งคำสั่ง openOrder: ${assetObj.id} ${action.toUpperCase()} $${cleanAmount} (${durationSec}s · reqId=${requestId})`,
      });
    }

    this.setBalance(this.accountType, Math.max(0, currentBalance - cleanAmount));

    const order = {
      id: orderId,
      requestId,
      serverOrderId: null,
      assetId: assetObj.id,
      symbol: assetObj.symbol,
      direction: normalizedDirection,
      amount: cleanAmount,
      payoutPercent: assetObj.payout,
      expirationMinutes,
      durationSec,
      entryPrice,
      preTradeBalance,
      openedAt,
      expiresAt: openedAt + durationMs,
      accountType: this.accountType,
      reason: reason || "",
    };

    this.pendingOrders.set(orderId, order);

    if (this.mode === "mock") {
      const settleDelay = this.forcedNextPullback ? 5000 : durationMs;
      setTimeout(() => {
        this.settleMockOrder(orderId);
      }, settleDelay);
    }

    return order;
  }

  /**
   * Wrapper compatible with BotManager ({ assetId, direction, amount, expirationMinutes, reason })
   */
  async placeOrder({ assetId, direction, amount, expirationMinutes, reason }) {
    return this.placeTrade(
      assetId,
      amount,
      direction,
      (Number(expirationMinutes) || 1) * 60,
      reason
    );
  }

  settleMockOrder(orderId) {
    const order = this.pendingOrders.get(orderId);
    if (!order) return;
    this.pendingOrders.delete(orderId);

    const asset = this.assets.get(order.assetId);
    const currentPrice = asset ? asset.price : order.entryPrice;

    let exitPrice = currentPrice;
    if (Math.abs(exitPrice - order.entryPrice) < Number.EPSILON && asset) {
      const nudge = (Math.random() > 0.42 ? 1 : -1) * asset.vol * 0.6;
      exitPrice = roundToDigits(
        order.direction === "CALL" ? order.entryPrice + nudge : order.entryPrice - nudge,
        asset.digits
      );
    }

    let status = "TIE";
    if (order.direction === "CALL") {
      if (exitPrice > order.entryPrice) status = "WIN";
      else if (exitPrice < order.entryPrice) status = "LOSS";
    } else {
      if (exitPrice < order.entryPrice) status = "WIN";
      else if (exitPrice > order.entryPrice) status = "LOSS";
    }

    let payoutReturn = 0;
    let pnl = 0;
    if (status === "WIN") {
      const profit = roundToDigits(order.amount * (order.payoutPercent / 100), 2);
      payoutReturn = order.amount + profit;
      pnl = profit;
    } else if (status === "TIE") {
      payoutReturn = order.amount;
      pnl = 0;
    } else {
      payoutReturn = 0;
      pnl = -order.amount;
    }

    const updatedBal = this.getActiveBalance() + payoutReturn;
    this.setBalance(order.accountType, updatedBal);

    this.emit("orderSettled", {
      ...order,
      closedAt: Date.now(),
      exitPrice,
      status,
      pnl,
      newBalance: updatedBal,
    });
  }

  handleLiveOrderOpened(eventData) {
    if (!eventData || typeof eventData !== "object") return;
    const reqId = eventData.requestId;
    const serverId = eventData.id || eventData.dealId || eventData.orderId;

    for (const order of this.pendingOrders.values()) {
      if (
        (reqId !== undefined && order.requestId === Number(reqId)) ||
        (!order.serverOrderId &&
          order.assetId === eventData.asset &&
          Math.abs(order.amount - Number(eventData.amount || order.amount)) < 0.01)
      ) {
        if (serverId) order.serverOrderId = String(serverId);
        if (typeof eventData.openPrice === "number") {
          order.entryPrice = eventData.openPrice;
        }
        this.emit("log", {
          level: "trade",
          category: "ORDER",
          message: `[LIVE WS] ยืนยันเปิดออเดอร์สำเร็จ (Server Deal ID: ${order.serverOrderId || "-"} · Entry ${order.entryPrice})`,
        });
        break;
      }
    }
  }

  handleLiveOrderFailed(eventData) {
    const reqId = eventData?.requestId;
    for (const [key, order] of this.pendingOrders.entries()) {
      if (reqId !== undefined && order.requestId === Number(reqId)) {
        this.pendingOrders.delete(key);
        this.setBalance(order.accountType, this.getActiveBalance() + order.amount);
        this.emit("log", {
          level: "error",
          category: "ORDER",
          message: `[LIVE WS] เปิดออเดอร์ไม่สำเร็จ: ${JSON.stringify(eventData)}`,
        });
        this.emit("connectionChanged", this.getConnectionState());
        break;
      }
    }
  }

  handleLiveOrderSettlement(eventData) {
    const deals = Array.isArray(eventData?.deals)
      ? eventData.deals
      : Array.isArray(eventData)
      ? eventData
      : eventData && typeof eventData === "object"
      ? [eventData]
      : [];

    for (const deal of deals) {
      if (!deal || typeof deal !== "object") continue;
      const dealId = deal.id ? String(deal.id) : null;
      const reqId = deal.requestId !== undefined ? Number(deal.requestId) : null;

      let matchedKey = null;
      let matchedOrder = null;

      for (const [key, order] of this.pendingOrders.entries()) {
        if (
          (dealId && order.serverOrderId === dealId) ||
          (reqId !== null && order.requestId === reqId) ||
          (deal.asset &&
            order.assetId === deal.asset &&
            Math.abs(order.amount - Number(deal.amount || order.amount)) < 0.01)
        ) {
          matchedKey = key;
          matchedOrder = order;
          break;
        }
      }

      if (!matchedOrder) continue;
      this.pendingOrders.delete(matchedKey);

      const exitPrice =
        typeof deal.closePrice === "number"
          ? deal.closePrice
          : typeof deal.exitPrice === "number"
          ? deal.exitPrice
          : matchedOrder.entryPrice;

      let pnl = 0;
      let status = "TIE";
      if (typeof deal.profit === "number") {
        const isWin =
          matchedOrder.direction === "CALL"
            ? exitPrice > matchedOrder.entryPrice
            : exitPrice < matchedOrder.entryPrice;
        if (deal.profit > 0) {
          status = "WIN";
          pnl =
            deal.profit > matchedOrder.amount * 1.1
              ? roundToDigits(deal.profit - matchedOrder.amount, 2)
              : roundToDigits(deal.profit, 2);
        } else if (deal.profit < 0) {
          status = "LOSS";
          pnl = roundToDigits(deal.profit, 2);
        } else if (isWin) {
          status = "WIN";
          pnl = roundToDigits(matchedOrder.amount * (matchedOrder.payoutPercent / 100), 2);
        } else {
          status = exitPrice === matchedOrder.entryPrice ? "TIE" : "LOSS";
          pnl = status === "LOSS" ? -matchedOrder.amount : 0;
        }
      } else {
        if (matchedOrder.direction === "CALL") {
          status =
            exitPrice > matchedOrder.entryPrice
              ? "WIN"
              : exitPrice < matchedOrder.entryPrice
              ? "LOSS"
              : "TIE";
        } else {
          status =
            exitPrice < matchedOrder.entryPrice
              ? "WIN"
              : exitPrice > matchedOrder.entryPrice
              ? "LOSS"
              : "TIE";
        }
        pnl =
          status === "WIN"
            ? roundToDigits(matchedOrder.amount * (matchedOrder.payoutPercent / 100), 2)
            : status === "LOSS"
            ? -matchedOrder.amount
            : 0;
      }

      const payoutReturn =
        status === "WIN"
          ? matchedOrder.amount + pnl
          : status === "TIE"
          ? matchedOrder.amount
          : 0;

      const updatedBal =
        typeof deal.balance === "number"
          ? deal.balance
          : this.getActiveBalance() + payoutReturn;
      this.setBalance(matchedOrder.accountType, updatedBal);

      this.emit("orderSettled", {
        ...matchedOrder,
        closedAt: Date.now(),
        exitPrice,
        status,
        pnl,
        newBalance: updatedBal,
      });
    }
  }

  /**
   * Injects a controlled M1 pullback setup in Mock Mode so users can immediately
   * test the :00 Candle Confirmation -> Confluence Signal -> Order Execution flow.
   */
  triggerMockPullbackSetup(assetId, direction) {
    const asset = this.assets.get(assetId);
    const candles = this.candlesByAsset.get(assetId);
    if (!asset || !candles || candles.length < 200) return null;

    const anchor = candles[candles.length - 30].close;
    const step = asset.vol * 0.55;

    if (direction === "CALL") {
      for (let i = 28; i >= 2; i--) {
        const idx = candles.length - i;
        const prev = i === 28 ? anchor : candles[idx - 1].close;
        const gain = i > 10 ? step * 0.85 : step * 0.28;
        const nextClose = roundToDigits(prev + gain, asset.digits);
        candles[idx].open = prev;
        candles[idx].close = nextClose;
        candles[idx].high = roundToDigits(nextClose + step * 0.18, asset.digits);
        candles[idx].low = roundToDigits(prev - step * 0.1, asset.digits);
      }
      const prevClose = candles[candles.length - 2].close;
      const drop = step * 3.9;
      const last = candles[candles.length - 1];
      last.open = prevClose;
      last.close = roundToDigits(prevClose - drop, asset.digits);
      last.low = roundToDigits(last.close - step * 1.4, asset.digits);
      last.high = prevClose;
      asset.price = last.close;
    } else {
      for (let i = 28; i >= 2; i--) {
        const idx = candles.length - i;
        const prev = i === 28 ? anchor : candles[idx - 1].close;
        const loss = i > 10 ? step * 0.85 : step * 0.28;
        const nextClose = roundToDigits(prev - loss, asset.digits);
        candles[idx].open = prev;
        candles[idx].close = nextClose;
        candles[idx].low = roundToDigits(nextClose - step * 0.18, asset.digits);
        candles[idx].high = roundToDigits(prev + step * 0.1, asset.digits);
      }
      const prevClose = candles[candles.length - 2].close;
      const spike = step * 3.9;
      const last = candles[candles.length - 1];
      last.open = prevClose;
      last.close = roundToDigits(prevClose + spike, asset.digits);
      last.high = roundToDigits(last.close + step * 1.4, asset.digits);
      last.low = prevClose;
      asset.price = last.close;
    }

    this.forcedNextPullback = { assetId, direction };
    return candles[candles.length - 1];
  }

  applyExternalPriceTick(assetId, price, timestampSec) {
    const asset = this.assets.get(assetId);
    const candles = this.candlesByAsset.get(assetId);
    if (!asset || !candles) return;

    const cleanPrice = roundToDigits(price, asset.digits);
    asset.price = cleanPrice;

    const epoch = timestampSec - (timestampSec % 60);
    const last = candles[candles.length - 1];

    if (!last || epoch > last.epoch) {
      if (last) {
        this.emit("candleClosed", { assetId, closedCandle: { ...last } });
      }
      const newCandle = {
        epoch,
        open: cleanPrice,
        high: cleanPrice,
        low: cleanPrice,
        close: cleanPrice,
        volume: 1,
      };
      candles.push(newCandle);
      if (candles.length > 300) candles.shift();
    } else {
      last.close = cleanPrice;
      if (cleanPrice > last.high) last.high = cleanPrice;
      if (cleanPrice < last.low) last.low = cleanPrice;
      last.volume += 1;
    }

    this.emit("tick", {
      assetId,
      price: cleanPrice,
      epoch,
    });
  }

  startMarketClock() {
    if (this.tickTimer) clearInterval(this.tickTimer);

    this.tickTimer = setInterval(() => {
      const nowSec = Math.floor(Date.now() / 1000);
      const currentMinuteEpoch = nowSec - (nowSec % 60);
      const secondsToNextCandle = 60 - (nowSec % 60);

      if (this.mode === "live" && this.status === "connected") {
        for (const [assetId] of this.assets.entries()) {
          const candles = this.candlesByAsset.get(assetId);
          if (!candles || candles.length === 0) continue;
          const last = candles[candles.length - 1];
          if (currentMinuteEpoch > last.epoch) {
            const closedCandle = { ...last };
            const nextOpen = closedCandle.close;
            candles.push({
              epoch: currentMinuteEpoch,
              open: nextOpen,
              high: nextOpen,
              low: nextOpen,
              close: nextOpen,
              volume: 1,
            });
            if (candles.length > 300) candles.shift();
            this.emit("candleClosed", { assetId, closedCandle });
          }
        }
        this.emit("clock", {
          serverTime: Date.now(),
          secondsToNextCandle,
        });
        return;
      }

      for (const [assetId, asset] of this.assets.entries()) {
        const candles = this.candlesByAsset.get(assetId);
        if (!candles || candles.length === 0) continue;

        let last = candles[candles.length - 1];

        if (currentMinuteEpoch > last.epoch) {
          const closedCandle = { ...last };
          const nextOpen = closedCandle.close;
          const newCandle = {
            epoch: currentMinuteEpoch,
            open: nextOpen,
            high: nextOpen,
            low: nextOpen,
            close: nextOpen,
            volume: 1,
          };
          candles.push(newCandle);
          if (candles.length > 300) candles.shift();

          this.emit("candleClosed", { assetId, closedCandle });
          if (this.forcedNextPullback && this.forcedNextPullback.assetId === assetId) {
            this.forcedNextPullback = null;
          }
          last = newCandle;
        } else {
          const delta = (Math.random() - 0.495) * asset.vol * 0.45;
          const nextPrice = roundToDigits(Math.max(0.0001, last.close + delta), asset.digits);
          last.close = nextPrice;
          if (nextPrice > last.high) last.high = nextPrice;
          if (nextPrice < last.low) last.low = nextPrice;
          last.volume += 1;
          asset.price = nextPrice;
        }
      }

      const activeAsset = this.assets.get(this.activeAssetId);
      this.emit("tick", {
        assetId: this.activeAssetId,
        price: activeAsset ? activeAsset.price : 0,
        epoch: currentMinuteEpoch,
        secondsToNextCandle,
      });
    }, 1000);
  }

  destroy() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.disconnect();
  }
}

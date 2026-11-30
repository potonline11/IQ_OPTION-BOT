import crypto from "crypto";
import fs from "fs";
import path from "path";
import { EventEmitter } from "events";
import { evaluateConfluence } from "./signalEngine.js";
import type {
  BotStatus,
  DailyStats,
  DashboardState,
  EquityPoint,
  LogLevel,
  MoneyManagementConfig,
  SignalSnapshot,
  StrategyConfig,
  TerminalLog,
  TradeRecord,
} from "../src/types.js";

interface StoredAuthRecord {
  username: string;
  salt: string;
  hash: string;
  createdAt: number;
}

const AUTH_FILE_PATH = path.resolve(process.cwd(), ".auth_state.json");

export class BotManager extends EventEmitter {
  private bridge: any;
  private botStatus: BotStatus = "stopped";
  private circuitBreakerReason: string | null = null;

  private strategy: StrategyConfig = {
    assetId: "EURUSD_otc",
    expirationMinutes: 1,
    emaFastPeriod: 50,
    emaSlowPeriod: 200,
    requireEmaAlignment: false,
    rsiPeriod: 7,
    rsiOverbought: 75,
    rsiOversold: 25,
    bbPeriod: 20,
    bbStdDev: 2,
    confirmOnCandleClose: true,
  };

  private money: MoneyManagementConfig = {
    startingCapital: 100,
    baseAmountMode: "fixed_usd",
    baseAmount: 2,
    basePercent: 2,
    mode: "fixed",
    maxCompoundSteps: 3,
    martingaleMultiplier: 2.2,
    maxMartingaleSteps: 3,
    dailyTpMode: "usd",
    dailyTpValue: 15,
    dailySlMode: "usd",
    dailySlValue: 10,
    maxConsecutiveLosses: 3,
    minPayoutPercent: 80,
  };

  private stats: DailyStats;
  private latestSignal: SignalSnapshot | null = null;
  private activeTrades: TradeRecord[] = [];
  private tradeHistory: TradeRecord[] = [];
  private equityHistory: EquityPoint[] = [];
  private logs: TerminalLog[] = [];

  private currentStakeOverride: number | null = null;
  private secondsToNextCandle = 60;

  // Auth internals
  private sessionSecret: string;
  private revokedTokenIds = new Set<string>();
  private storedAdmin: StoredAuthRecord | null = null;

  constructor(bridge: any) {
    super();
    this.bridge = bridge;
    this.sessionSecret =
      process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
        ? process.env.SESSION_SECRET.trim()
        : crypto.randomBytes(32).toString("hex");

    this.loadStoredAdmin();

    const startBal = this.bridge.getActiveBalance();
    this.stats = {
      startingBalance: startBal,
      currentBalance: startBal,
      dailyPnl: 0,
      dailyPnlPercent: 0,
      totalTrades: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      winRate: 0,
      consecutiveLosses: 0,
      consecutiveWins: 0,
      currentMmStep: 1,
      nextStake: this.computeBaseStake(startBal),
    };

    this.equityHistory = [
      {
        time: Date.now(),
        balance: startBal,
        pnl: 0,
      },
    ];

    this.addLog(
      "info",
      "SYSTEM",
      `เริ่มต้นระบบ PocketQuant Engine (Capital: $${this.money.startingCapital.toFixed(2)} · Base Stake: $${this.stats.nextStake.toFixed(2)})`
    );

    this.evaluateLatestSignal();
    this.bindBridgeEvents();
  }

  private loadStoredAdmin() {
    try {
      if (fs.existsSync(AUTH_FILE_PATH)) {
        const raw = fs.readFileSync(AUTH_FILE_PATH, "utf-8");
        const parsed = JSON.parse(raw);
        if (parsed && parsed.username && parsed.salt && parsed.hash) {
          this.storedAdmin = parsed;
        }
      }
    } catch {
      this.storedAdmin = null;
    }
  }

  // ==================== AUTHENTICATION ====================

  isEnvAuthConfigured(): boolean {
    return Boolean(
      process.env.DASHBOARD_PASSWORD && process.env.DASHBOARD_PASSWORD.trim().length > 0
    );
  }

  isAuthConfigured(): boolean {
    return this.isEnvAuthConfigured() || this.storedAdmin !== null;
  }

  claimFirstRunAdmin(username: string, password: string): { token: string; username: string } {
    if (this.isEnvAuthConfigured() || this.storedAdmin !== null) {
      throw new Error("บัญชีผู้ดูแลระบบถูกตั้งค่าไว้แล้ว ไม่สามารถตั้งซ้ำได้");
    }
    const cleanUser = username.trim();
    if (cleanUser.length < 3 || cleanUser.length > 40) {
      throw new Error("ชื่อผู้ใช้ต้องมีความยาว 3–40 ตัวอักษร");
    }
    if (password.length < 6) {
      throw new Error("รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร");
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    const record: StoredAuthRecord = {
      username: cleanUser,
      salt,
      hash,
      createdAt: Date.now(),
    };

    fs.writeFileSync(AUTH_FILE_PATH, JSON.stringify(record, null, 2), { mode: 0o600 });
    this.storedAdmin = record;

    const token = this.issueToken(cleanUser);
    return { token, username: cleanUser };
  }

  verifyLogin(username: string, password: string): { token: string; username: string } {
    if (!this.isAuthConfigured()) {
      throw new Error("กรุณาตั้งค่ารหัสผ่านผู้ดูแลระบบก่อนเข้าสู่ระบบ");
    }

    const cleanUser = username.trim();

    if (this.isEnvAuthConfigured()) {
      const expectedUser = (process.env.DASHBOARD_USERNAME || "admin").trim();
      const expectedPass = process.env.DASHBOARD_PASSWORD || "";

      const userMatch = this.safeCompare(cleanUser, expectedUser);
      const passMatch = this.safeCompare(password, expectedPass);

      if (!userMatch || !passMatch) {
        throw new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
      }
      return { token: this.issueToken(expectedUser), username: expectedUser };
    }

    if (!this.storedAdmin) {
      throw new Error("ไม่พบข้อมูลบัญชีผู้ดูแลระบบ");
    }

    const userMatch = this.safeCompare(cleanUser, this.storedAdmin.username);
    const computedHash = crypto.scryptSync(password, this.storedAdmin.salt, 64).toString("hex");
    const passMatch = this.safeCompare(computedHash, this.storedAdmin.hash);

    if (!userMatch || !passMatch) {
      throw new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    }

    return { token: this.issueToken(this.storedAdmin.username), username: this.storedAdmin.username };
  }

  private safeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  issueToken(username: string): string {
    const payload = {
      sub: username,
      jti: crypto.randomBytes(12).toString("hex"),
      iat: Date.now(),
      exp: Date.now() + 24 * 60 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = crypto
      .createHmac("sha256", this.sessionSecret)
      .update(encoded)
      .digest("base64url");
    return `${encoded}.${sig}`;
  }

  verifyToken(token: string | undefined | null): { username: string; jti: string } | null {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;

    const expectedSig = crypto
      .createHmac("sha256", this.sessionSecret)
      .update(encoded)
      .digest("base64url");

    if (!this.safeCompare(sig, expectedSig)) return null;

    try {
      const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
      if (!payload.sub || !payload.exp || !payload.jti) return null;
      if (Date.now() > payload.exp) return null;
      if (this.revokedTokenIds.has(payload.jti)) return null;
      return { username: payload.sub, jti: payload.jti };
    } catch {
      return null;
    }
  }

  revokeToken(token: string | undefined | null) {
    const verified = this.verifyToken(token);
    if (verified) {
      this.revokedTokenIds.add(verified.jti);
    }
  }

  // ==================== BRIDGE EVENTS & ENGINE ====================

  private bindBridgeEvents() {
    this.bridge.on("log", (entry: { level: LogLevel; category: TerminalLog["category"]; message: string }) => {
      this.addLog(entry.level, entry.category, entry.message);
      this.broadcastState();
    });

    this.bridge.on("connectionChanged", () => {
      this.syncBalanceFromBridge();
      this.broadcastState();
    });

    this.bridge.on("balanceUpdated", () => {
      this.syncBalanceFromBridge();
      this.broadcastState();
    });

    this.bridge.on("tick", (tick: { assetId: string; secondsToNextCandle?: number }) => {
      if (typeof tick.secondsToNextCandle === "number") {
        this.secondsToNextCandle = tick.secondsToNextCandle;
      }
      if (tick.assetId === this.strategy.assetId) {
        this.evaluateLatestSignal();
        this.emit("tickUpdate", {
          assetId: this.strategy.assetId,
          candles: this.bridge.getCandles(this.strategy.assetId).slice(-120),
          latestSignal: this.latestSignal,
          secondsToNextCandle: this.secondsToNextCandle,
          assets: this.bridge.getAssetsSnapshot(),
          serverTime: Date.now(),
        });
      }
    });

    this.bridge.on("clock", (clk: { secondsToNextCandle: number }) => {
      this.secondsToNextCandle = clk.secondsToNextCandle;
    });

    this.bridge.on("candleClosed", ({ assetId }: { assetId: string }) => {
      if (assetId === this.strategy.assetId) {
        this.onActiveCandleClosed();
      }
    });

    this.bridge.on("orderSettled", (settlement: any) => {
      this.handleOrderSettled(settlement);
    });
  }

  private evaluateLatestSignal() {
    const candles = this.bridge.getCandles(this.strategy.assetId);
    // Evaluate on the most recently CLOSED candle when confirmOnCandleClose is enabled,
    // or live developing candle for visual monitoring; signal execution only happens in onActiveCandleClosed.
    const evalIdx = candles.length >= 2 ? candles.length - 2 : candles.length - 1;
    this.latestSignal = evaluateConfluence(candles, this.strategy, evalIdx);
  }

  private async onActiveCandleClosed() {
    const candles = this.bridge.getCandles(this.strategy.assetId);
    if (candles.length < 2) return;

    // Index candles.length - 2 is the candle that JUST closed at :00
    const closedIdx = candles.length - 2;
    const snapshot = evaluateConfluence(candles, this.strategy, closedIdx);
    this.latestSignal = snapshot;

    if (!snapshot) return;

    const ema50Str = snapshot.emaFast !== null ? snapshot.emaFast.toFixed(4) : "-";
    const ema200Str = snapshot.emaSlow !== null ? snapshot.emaSlow.toFixed(4) : "-";
    const rsiStr = snapshot.rsi !== null ? snapshot.rsi.toFixed(1) : "-";

    this.addLog(
      snapshot.signal ? "signal" : "info",
      "SIGNAL",
      `[M1 Close :00] ${this.getAssetSymbol(this.strategy.assetId)} C=${snapshot.close} | EMA50=${ema50Str} EMA200=${ema200Str} | RSI(${this.strategy.rsiPeriod})=${rsiStr} | BB=${snapshot.bbTouch} -> ${snapshot.signal ?? "WAIT"}`
    );

    if (this.botStatus === "running" && snapshot.signal) {
      await this.tryExecuteSignal(snapshot.signal, snapshot.reason);
    }

    this.broadcastState();
  }

  private async tryExecuteSignal(direction: "CALL" | "PUT", reason: string) {
    if (this.botStatus !== "running") return;

    const conn = this.bridge.getConnectionState();
    if (conn.status !== "connected") {
      this.addLog("warn", "ORDER", "ข้ามสัญญาณ: ยังไม่ได้เชื่อมต่อ Pocket Option Bridge");
      return;
    }

    // Prevent overlapping trades on the same cycle so Martingale / Compounding stays strictly sequential
    if (this.activeTrades.length > 0) {
      this.addLog("warn", "ORDER", `ข้ามสัญญาณ ${direction}: มีออเดอร์ที่กำลังรอผลอยู่ (${this.activeTrades[0].id})`);
      return;
    }

    // Check Circuit Breaker BEFORE firing order (including Payout < 80%)
    if (this.checkCircuitBreakers()) {
      return;
    }

    const stake = this.stats.nextStake;
    const balance = this.bridge.getActiveBalance();
    if (stake > balance) {
      this.tripCircuitBreaker(`ยอดเงินคงเหลือ ($${balance.toFixed(2)}) ไม่พอสำหรับไม้ถัดไป ($${stake.toFixed(2)})`);
      return;
    }

    try {
      const order = await this.bridge.placeTrade(
        this.strategy.assetId,
        stake,
        direction,
        this.strategy.expirationMinutes * 60,
        reason
      );

      const tradeRecord: TradeRecord = {
        id: order.id,
        openedAt: order.openedAt,
        closedAt: null,
        assetId: order.assetId,
        symbol: order.symbol,
        direction: order.direction,
        expirationMinutes: order.expirationMinutes,
        stake: order.amount,
        payoutPercent: order.payoutPercent,
        entryPrice: order.entryPrice,
        exitPrice: null,
        mmMode: this.money.mode,
        mmStep: this.stats.currentMmStep,
        status: "OPEN",
        pnl: 0,
        accountType: order.accountType,
        reason,
      };

      this.activeTrades.unshift(tradeRecord);
      this.stats.currentBalance = this.bridge.getActiveBalance();

      this.addLog(
        "trade",
        "ORDER",
        `ยิงออเดอร์ ${direction} ${order.symbol} | Stake: $${order.amount.toFixed(2)} (Step #${this.stats.currentMmStep}) | Exp: ${order.expirationMinutes}m | Payout: ${order.payoutPercent}% @ ${order.entryPrice}`
      );
      this.broadcastState();
    } catch (err: any) {
      this.addLog("error", "ORDER", `ส่งออเดอร์ไม่สำเร็จ: ${err.message}`);
    }
  }

  private handleOrderSettled(settlement: any) {
    const activeIdx = this.activeTrades.findIndex((t) => t.id === settlement.id);
    let baseRecord: TradeRecord;
    if (activeIdx !== -1) {
      baseRecord = this.activeTrades[activeIdx];
      this.activeTrades.splice(activeIdx, 1);
    } else {
      baseRecord = {
        id: settlement.id,
        openedAt: settlement.openedAt,
        closedAt: settlement.closedAt,
        assetId: settlement.assetId,
        symbol: settlement.symbol,
        direction: settlement.direction,
        expirationMinutes: settlement.expirationMinutes,
        stake: settlement.amount,
        payoutPercent: settlement.payoutPercent,
        entryPrice: settlement.entryPrice,
        exitPrice: settlement.exitPrice,
        mmMode: this.money.mode,
        mmStep: this.stats.currentMmStep,
        status: settlement.status,
        pnl: settlement.pnl,
        accountType: settlement.accountType,
        reason: settlement.reason || "",
      };
    }

    const finished: TradeRecord = {
      ...baseRecord,
      closedAt: settlement.closedAt,
      exitPrice: settlement.exitPrice,
      status: settlement.status,
      pnl: Math.round(settlement.pnl * 100) / 100,
    };

    this.tradeHistory.unshift(finished);
    if (this.tradeHistory.length > 300) this.tradeHistory.pop();

    // Update Daily Stats
    this.stats.totalTrades += 1;
    if (finished.status === "WIN") {
      this.stats.wins += 1;
      this.stats.consecutiveWins += 1;
      this.stats.consecutiveLosses = 0;
    } else if (finished.status === "LOSS") {
      this.stats.losses += 1;
      this.stats.consecutiveLosses += 1;
      this.stats.consecutiveWins = 0;
    } else {
      this.stats.ties += 1;
    }

    const decided = this.stats.wins + this.stats.losses;
    this.stats.winRate = decided > 0 ? Math.round((this.stats.wins / decided) * 1000) / 10 : 0;

    this.stats.currentBalance = this.bridge.getActiveBalance();
    this.stats.dailyPnl =
      Math.round((this.stats.currentBalance - this.stats.startingBalance) * 100) / 100;
    this.stats.dailyPnlPercent =
      this.stats.startingBalance > 0
        ? Math.round((this.stats.dailyPnl / this.stats.startingBalance) * 10000) / 100
        : 0;

    // Advance Money Management state
    this.updateMoneyManagementAfterTrade(finished);

    this.equityHistory.push({
      time: finished.closedAt || Date.now(),
      balance: this.stats.currentBalance,
      pnl: this.stats.dailyPnl,
    });
    if (this.equityHistory.length > 200) this.equityHistory.shift();

    const sign = finished.pnl >= 0 ? "+" : "";
    this.addLog(
      finished.status === "WIN" ? "trade" : finished.status === "LOSS" ? "warn" : "info",
      "ORDER",
      `ปิดออเดอร์ ${finished.symbol} ${finished.direction} -> ${finished.status} (${sign}$${finished.pnl.toFixed(2)}) | Balance: $${this.stats.currentBalance.toFixed(2)} | Next Stake: $${this.stats.nextStake.toFixed(2)}`
    );

    // Evaluate Circuit Breakers immediately after settlement
    this.checkCircuitBreakers();
    this.broadcastState();
  }

  private computeBaseStake(balance: number): number {
    if (this.money.baseAmountMode === "percent") {
      const calc = (balance * this.money.basePercent) / 100;
      return Math.max(1, Math.round(calc * 100) / 100);
    }
    return Math.max(1, Math.round(this.money.baseAmount * 100) / 100);
  }

  private updateMoneyManagementAfterTrade(trade: TradeRecord) {
    const baseStake = this.computeBaseStake(this.stats.currentBalance);

    if (trade.status === "TIE") {
      // Keep same step & stake on tie
      return;
    }

    if (this.money.mode === "fixed") {
      this.stats.currentMmStep = 1;
      this.currentStakeOverride = null;
      this.stats.nextStake = baseStake;
      return;
    }

    if (this.money.mode === "compounding") {
      const maxSteps = Math.min(3, Math.max(1, this.money.maxCompoundSteps));
      if (trade.status === "WIN") {
        if (this.stats.currentMmStep < maxSteps) {
          this.stats.currentMmStep += 1;
          const compounded = Math.round((trade.stake + trade.pnl) * 100) / 100;
          this.currentStakeOverride = compounded;
          this.stats.nextStake = compounded;
        } else {
          // Completed max compounding chain (e.g. 3 steps) -> reset to base stake
          this.stats.currentMmStep = 1;
          this.currentStakeOverride = null;
          this.stats.nextStake = baseStake;
          this.addLog(
            "info",
            "SYSTEM",
            `Compounding ครบ ${maxSteps} ชั้นสำเร็จ รีเซ็ตขนาดไม้กลับเป็น $${baseStake.toFixed(2)}`
          );
        }
      } else {
        this.stats.currentMmStep = 1;
        this.currentStakeOverride = null;
        this.stats.nextStake = baseStake;
      }
      return;
    }

    if (this.money.mode === "martingale") {
      const maxSteps = Math.min(3, Math.max(2, this.money.maxMartingaleSteps));
      if (trade.status === "LOSS") {
        if (this.stats.currentMmStep < maxSteps) {
          this.stats.currentMmStep += 1;
          const nextMg = Math.round(trade.stake * this.money.martingaleMultiplier * 100) / 100;
          this.currentStakeOverride = nextMg;
          this.stats.nextStake = nextMg;
        } else {
          this.stats.currentMmStep = 1;
          this.currentStakeOverride = null;
          this.stats.nextStake = baseStake;
          this.addLog(
            "warn",
            "GUARD",
            `Limited Martingale ครบจำกัดสูงสุด ${maxSteps} ไม้ รีเซ็ตขนาดไม้เป็น $${baseStake.toFixed(2)}`
          );
        }
      } else {
        // Reset on WIN
        this.stats.currentMmStep = 1;
        this.currentStakeOverride = null;
        this.stats.nextStake = baseStake;
      }
    }
  }

  public checkCircuitBreakers(): boolean {
    if (this.botStatus === "emergency_stopped") return true;

    const tpLimit =
      this.money.dailyTpMode === "usd"
        ? this.money.dailyTpValue
        : (this.stats.startingBalance * this.money.dailyTpValue) / 100;

    const slLimit =
      this.money.dailySlMode === "usd"
        ? this.money.dailySlValue
        : (this.stats.startingBalance * this.money.dailySlValue) / 100;

    if (this.stats.dailyPnl >= tpLimit && tpLimit > 0) {
      this.tripCircuitBreaker(
        `Daily Take Profit ถึงเป้าหมาย (+$${this.stats.dailyPnl.toFixed(2)} >= +$${tpLimit.toFixed(2)})`
      );
      return true;
    }

    if (this.stats.dailyPnl <= -slLimit && slLimit > 0) {
      this.tripCircuitBreaker(
        `Daily Stop Loss ถึงจุดตัดขาดทุน ($${this.stats.dailyPnl.toFixed(2)} <= -$${slLimit.toFixed(2)})`
      );
      return true;
    }

    if (this.stats.consecutiveLosses >= this.money.maxConsecutiveLosses) {
      this.tripCircuitBreaker(
        `แพ้ติดต่อกันครบ ${this.stats.consecutiveLosses} ไม้ (จำกัดสูงสุด ${this.money.maxConsecutiveLosses} ไม้)`
      );
      return true;
    }

    const activeAsset = this.bridge
      .getAssetsSnapshot()
      .find((a: any) => a.id === this.strategy.assetId);

    if (activeAsset && activeAsset.payout < this.money.minPayoutPercent) {
      this.tripCircuitBreaker(
        `อัตราจ่ายของ ${activeAsset.symbol} อยู่ที่ ${activeAsset.payout}% (ต่ำกว่าเกณฑ์ขั้นต่ำ ${this.money.minPayoutPercent}%)`
      );
      return true;
    }

    return false;
  }

  private tripCircuitBreaker(reason: string) {
    if (this.botStatus === "circuit_breaker" && this.circuitBreakerReason === reason) return;
    this.botStatus = "circuit_breaker";
    this.circuitBreakerReason = reason;
    this.addLog("error", "GUARD", `CIRCUIT BREAKER ทำงาน: หยุดบอทอัตโนมัติ — ${reason}`);
    this.broadcastState();
  }

  // ==================== COMMANDS ====================

  startBot() {
    const conn = this.bridge.getConnectionState();
    if (conn.status !== "connected") {
      throw new Error("กรุณาเชื่อมต่อ Pocket Option (Live WebSocket หรือ Mock Simulation) ก่อนเริ่มบอท");
    }
    if (this.botStatus === "emergency_stopped") {
      throw new Error("บอทอยู่ในสถานะ Emergency Stop กรุณากด Reset สถานะฉุกเฉินก่อน");
    }

    // Check payout & daily thresholds before starting
    const activeAsset = this.bridge
      .getAssetsSnapshot()
      .find((a: any) => a.id === this.strategy.assetId);
    if (activeAsset && activeAsset.payout < this.money.minPayoutPercent) {
      this.tripCircuitBreaker(
        `อัตราจ่ายของ ${activeAsset.symbol} (${activeAsset.payout}%) ต่ำกว่าเกณฑ์ ${this.money.minPayoutPercent}%`
      );
      throw new Error(this.circuitBreakerReason || "Payout ต่ำกว่าเกณฑ์ขั้นต่ำ");
    }

    if (this.checkCircuitBreakers()) {
      throw new Error(this.circuitBreakerReason || "ติดเงื่อนไข Circuit Breaker");
    }

    this.botStatus = "running";
    this.circuitBreakerReason = null;
    this.addLog(
      "info",
      "SYSTEM",
      `START BOT: เริ่มทำงานอัตโนมัติบน ${this.getAssetSymbol(this.strategy.assetId)} (${this.strategy.expirationMinutes}m · ${this.money.mode.toUpperCase()} · Stake $${this.stats.nextStake.toFixed(2)})`
    );
    this.broadcastState();
  }

  stopBot() {
    if (this.botStatus === "stopped") return;
    this.botStatus = "stopped";
    this.addLog("warn", "SYSTEM", "STOP BOT: หยุดการทำงานของบอทแล้ว");
    this.broadcastState();
  }

  emergencyStop() {
    this.botStatus = "emergency_stopped";
    this.circuitBreakerReason = "ผู้ใช้งานกดปุ่ม EMERGENCY STOP ฉุกเฉิน";
    this.addLog("error", "GUARD", "EMERGENCY STOP: หยุดบอทฉุกเฉินทันทีและล็อกการออกออเดอร์ทั้งหมด");
    this.broadcastState();
  }

  resetCircuitBreaker() {
    this.botStatus = "stopped";
    this.circuitBreakerReason = null;
    this.stats.consecutiveLosses = 0;
    this.stats.currentMmStep = 1;
    this.currentStakeOverride = null;
    this.stats.nextStake = this.computeBaseStake(this.stats.currentBalance);
    this.addLog("info", "GUARD", "รีเซ็ตสถานะ Circuit Breaker / Emergency Stop เรียบร้อย");
    this.broadcastState();
  }

  resetDailyStats() {
    const bal = this.bridge.getActiveBalance();
    this.stats.startingBalance = bal;
    this.stats.currentBalance = bal;
    this.stats.dailyPnl = 0;
    this.stats.dailyPnlPercent = 0;
    this.stats.totalTrades = 0;
    this.stats.wins = 0;
    this.stats.losses = 0;
    this.stats.ties = 0;
    this.stats.winRate = 0;
    this.stats.consecutiveLosses = 0;
    this.stats.consecutiveWins = 0;
    this.stats.currentMmStep = 1;
    this.currentStakeOverride = null;
    this.stats.nextStake = this.computeBaseStake(bal);
    this.equityHistory = [{ time: Date.now(), balance: bal, pnl: 0 }];
    this.circuitBreakerReason = null;
    if (this.botStatus === "circuit_breaker" || this.botStatus === "emergency_stopped") {
      this.botStatus = "stopped";
    }
    this.addLog("info", "SYSTEM", `รีเซ็ตสถิติรายวันใหม่ (Starting Balance: $${bal.toFixed(2)})`);
    this.broadcastState();
  }

  updateStrategy(patch: Partial<StrategyConfig>) {
    const prevAsset = this.strategy.assetId;
    this.strategy = {
      ...this.strategy,
      ...patch,
      emaFastPeriod: Math.max(5, Math.min(200, Number(patch.emaFastPeriod ?? this.strategy.emaFastPeriod))),
      emaSlowPeriod: Math.max(20, Math.min(300, Number(patch.emaSlowPeriod ?? this.strategy.emaSlowPeriod))),
      rsiPeriod: Math.max(2, Math.min(50, Number(patch.rsiPeriod ?? this.strategy.rsiPeriod))),
      rsiOverbought: Math.max(55, Math.min(95, Number(patch.rsiOverbought ?? this.strategy.rsiOverbought))),
      rsiOversold: Math.max(5, Math.min(45, Number(patch.rsiOversold ?? this.strategy.rsiOversold))),
      bbPeriod: Math.max(5, Math.min(60, Number(patch.bbPeriod ?? this.strategy.bbPeriod))),
      bbStdDev: Math.max(1, Math.min(4, Number(patch.bbStdDev ?? this.strategy.bbStdDev))),
    };

    if (patch.assetId && patch.assetId !== prevAsset) {
      this.bridge.setActiveAsset(patch.assetId);
    }

    this.evaluateLatestSignal();
    this.addLog(
      "info",
      "SYSTEM",
      `อัปเดตกลยุทธ์: ${this.getAssetSymbol(this.strategy.assetId)} Exp ${this.strategy.expirationMinutes}m | EMA(${this.strategy.emaFastPeriod}/${this.strategy.emaSlowPeriod}) | RSI(${this.strategy.rsiPeriod}: ${this.strategy.rsiOversold}/${this.strategy.rsiOverbought}) | BB(${this.strategy.bbPeriod},${this.strategy.bbStdDev})`
    );

    if (this.botStatus === "running") {
      this.checkCircuitBreakers();
    }
    this.broadcastState();
    return this.strategy;
  }

  updateMoneyConfig(patch: Partial<MoneyManagementConfig>) {
    this.money = {
      ...this.money,
      ...patch,
      startingCapital: Math.max(10, Number(patch.startingCapital ?? this.money.startingCapital)),
      baseAmount: Math.max(1, Number(patch.baseAmount ?? this.money.baseAmount)),
      basePercent: Math.max(0.5, Math.min(25, Number(patch.basePercent ?? this.money.basePercent))),
      maxCompoundSteps: Math.max(1, Math.min(3, Number(patch.maxCompoundSteps ?? this.money.maxCompoundSteps))),
      martingaleMultiplier: Math.max(1.5, Math.min(3.5, Number(patch.martingaleMultiplier ?? this.money.martingaleMultiplier))),
      maxMartingaleSteps: Number(patch.maxMartingaleSteps ?? this.money.maxMartingaleSteps) === 2 ? 2 : 3,
      dailyTpValue: Math.max(1, Number(patch.dailyTpValue ?? this.money.dailyTpValue)),
      dailySlValue: Math.max(1, Number(patch.dailySlValue ?? this.money.dailySlValue)),
      maxConsecutiveLosses: Math.max(1, Math.min(10, Number(patch.maxConsecutiveLosses ?? this.money.maxConsecutiveLosses))),
      minPayoutPercent: Math.max(50, Math.min(95, Number(patch.minPayoutPercent ?? this.money.minPayoutPercent))),
    };

    if (this.stats.currentMmStep === 1 || this.money.mode === "fixed") {
      this.stats.currentMmStep = 1;
      this.currentStakeOverride = null;
      this.stats.nextStake = this.computeBaseStake(this.stats.currentBalance);
    }

    this.addLog(
      "info",
      "SYSTEM",
      `อัปเดต Money Management: ${this.money.mode.toUpperCase()} | Base: $${this.computeBaseStake(this.stats.currentBalance).toFixed(2)} | TP: ${this.money.dailyTpValue}${this.money.dailyTpMode === "percent" ? "%" : "$"} | SL: ${this.money.dailySlValue}${this.money.dailySlMode === "percent" ? "%" : "$"} | Min Payout: ${this.money.minPayoutPercent}%`
    );

    if (this.botStatus === "running") {
      this.checkCircuitBreakers();
    }
    this.broadcastState();
    return this.money;
  }

  syncBalanceFromBridge() {
    const bal = this.bridge.getActiveBalance();
    this.stats.currentBalance = bal;
    if (this.stats.totalTrades === 0) {
      this.stats.startingBalance = bal;
      this.stats.dailyPnl = 0;
      this.stats.dailyPnlPercent = 0;
      this.equityHistory = [{ time: Date.now(), balance: bal, pnl: 0 }];
    } else {
      this.stats.dailyPnl = Math.round((bal - this.stats.startingBalance) * 100) / 100;
      this.stats.dailyPnlPercent =
        this.stats.startingBalance > 0
          ? Math.round((this.stats.dailyPnl / this.stats.startingBalance) * 10000) / 100
          : 0;
    }
    if (this.currentStakeOverride === null) {
      this.stats.nextStake = this.computeBaseStake(bal);
    }
  }

  async simulateMockConfluenceTrade(direction: "CALL" | "PUT") {
    if (this.bridge.mode !== "mock") {
      throw new Error("ฟังก์ชันจำลองสัญญาณใช้งานได้เฉพาะใน Mock Simulation Mode เท่านั้น");
    }
    if (this.bridge.getConnectionState().status !== "connected") {
      await this.bridge.connect({ accountType: this.bridge.accountType, mode: "mock" });
    }

    const setup = this.bridge.triggerMockPullbackSetup(this.strategy.assetId, direction);
    if (!setup) throw new Error("ไม่สามารถสร้างแท่งเทียนทดสอบได้");

    // Evaluate immediately as a simulated :00 close test so user sees instant log, chart update & execution
    const candles = this.bridge.getCandles(this.strategy.assetId);
    const snapshot = evaluateConfluence(candles, this.strategy, candles.length - 1);
    this.latestSignal = snapshot;

    this.addLog(
      "signal",
      "SIGNAL",
      `[Mock Confluence Test] ${this.getAssetSymbol(this.strategy.assetId)} -> ${direction} | RSI=${snapshot?.rsi?.toFixed(1) ?? "-"} | BB=${snapshot?.bbTouch ?? "-"}`
    );

    if (this.botStatus !== "running") {
      this.botStatus = "running";
      this.circuitBreakerReason = null;
    }

    await this.tryExecuteSignal(direction, snapshot?.reason || `Mock ${direction} Confluence Test`);
    this.broadcastState();
  }

  getAssetSymbol(assetId: string): string {
    const found = this.bridge.getAssetsSnapshot().find((a: any) => a.id === assetId);
    return found ? found.symbol : assetId;
  }

  addLog(level: LogLevel, category: TerminalLog["category"], message: string) {
    const entry: TerminalLog = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      level,
      category,
      message,
    };
    this.logs.unshift(entry);
    if (this.logs.length > 250) this.logs.pop();
  }

  clearLogs() {
    this.logs = [];
    this.addLog("info", "SYSTEM", "ล้างหน้าต่าง Terminal Logs แล้ว");
    this.broadcastState();
  }

  getTradesCsv(): string {
    const headers = [
      "Trade ID",
      "Opened At",
      "Closed At",
      "Account",
      "Asset",
      "Direction",
      "Expiration (Min)",
      "Stake ($)",
      "Payout (%)",
      "MM Mode",
      "MM Step",
      "Entry Price",
      "Exit Price",
      "Result",
      "PnL ($)",
    ];

    const sanitizeCell = (val: string | number | null): string => {
      const str = val === null || val === undefined ? "" : String(val);
      const safe = /^[=+\-@]/.test(str) && typeof val === "string" ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const rows = this.tradeHistory.map((t) => [
      sanitizeCell(t.id),
      sanitizeCell(new Date(t.openedAt).toISOString()),
      sanitizeCell(t.closedAt ? new Date(t.closedAt).toISOString() : ""),
      sanitizeCell(t.accountType.toUpperCase()),
      sanitizeCell(t.symbol),
      sanitizeCell(t.direction),
      sanitizeCell(t.expirationMinutes),
      sanitizeCell(t.stake.toFixed(2)),
      sanitizeCell(t.payoutPercent),
      sanitizeCell(t.mmMode),
      sanitizeCell(t.mmStep),
      sanitizeCell(t.entryPrice),
      sanitizeCell(t.exitPrice ?? ""),
      sanitizeCell(t.status),
      sanitizeCell(t.pnl.toFixed(2)),
    ]);

    return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  }

  getDashboardState(): DashboardState {
    return {
      botStatus: this.botStatus,
      circuitBreakerReason: this.circuitBreakerReason,
      connection: this.bridge.getConnectionState(),
      strategy: this.strategy,
      money: this.money,
      stats: {
        ...this.stats,
        currentBalance: this.bridge.getActiveBalance(),
      },
      assets: this.bridge.getAssetsSnapshot(),
      candles: this.bridge.getCandles(this.strategy.assetId).slice(-120),
      latestSignal: this.latestSignal,
      activeTrades: this.activeTrades,
      tradeHistory: this.tradeHistory,
      equityHistory: this.equityHistory,
      logs: this.logs,
      secondsToNextCandle: this.secondsToNextCandle,
      serverTime: Date.now(),
    };
  }

  private broadcastState() {
    this.emit("stateChanged", this.getDashboardState());
  }
}

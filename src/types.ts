export type AccountType = "demo" | "real";
export type BridgeMode = "mock" | "live";
export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";
export type BotStatus = "stopped" | "running" | "emergency_stopped" | "circuit_breaker";
export type TradeDirection = "CALL" | "PUT";
export type MoneyManagementMode = "fixed" | "compounding" | "martingale";
export type LogLevel = "info" | "signal" | "trade" | "warn" | "error";

export interface Candle {
  epoch: number; // Start of M1 candle in unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AssetInfo {
  id: string;
  symbol: string;
  label: string;
  isOtc: boolean;
  payout: number; // e.g. 92 means 92%
  digits: number;
  price: number;
}

export interface StrategyConfig {
  assetId: string;
  expirationMinutes: 1 | 2 | 3 | 5;
  emaFastPeriod: number; // Default 50
  emaSlowPeriod: number; // Default 200
  requireEmaAlignment: boolean; // Require EMA50 > EMA200 for CALL and EMA50 < EMA200 for PUT
  rsiPeriod: number; // Default 7 (supports 7 or 14 or custom)
  rsiOverbought: number; // Default 75
  rsiOversold: number; // Default 25
  bbPeriod: number; // Default 20
  bbStdDev: number; // Default 2
  confirmOnCandleClose: boolean; // True = evaluate & fire at :00 second of next M1 candle
}

export interface MoneyManagementConfig {
  startingCapital: number; // Default $100
  baseAmountMode: "fixed_usd" | "percent";
  baseAmount: number; // Default $2
  basePercent: number; // Default 2%
  mode: MoneyManagementMode;
  maxCompoundSteps: number; // Max 3
  martingaleMultiplier: number; // Default 2.2
  maxMartingaleSteps: 2 | 3; // 2 or 3 max steps
  dailyTpMode: "usd" | "percent";
  dailyTpValue: number; // Default $15 or 15%
  dailySlMode: "usd" | "percent";
  dailySlValue: number; // Default $10 or 10%
  maxConsecutiveLosses: number; // Default 3
  minPayoutPercent: number; // Default 80%
}

export interface SignalSnapshot {
  epoch: number;
  close: number;
  high: number;
  low: number;
  emaFast: number | null;
  emaSlow: number | null;
  rsi: number | null;
  bbUpper: number | null;
  bbMiddle: number | null;
  bbLower: number | null;
  trendBias: "BULLISH" | "BEARISH" | "NEUTRAL";
  bbTouch: "UPPER" | "LOWER" | "NONE";
  rsiZone: "OVERBOUGHT" | "OVERSOLD" | "NEUTRAL";
  signal: TradeDirection | null;
  reason: string;
}

export interface TradeRecord {
  id: string;
  openedAt: number;
  closedAt: number | null;
  assetId: string;
  symbol: string;
  direction: TradeDirection;
  expirationMinutes: number;
  stake: number;
  payoutPercent: number;
  entryPrice: number;
  exitPrice: number | null;
  mmMode: MoneyManagementMode;
  mmStep: number;
  status: "OPEN" | "WIN" | "LOSS" | "TIE";
  pnl: number;
  accountType: AccountType;
  reason: string;
}

export interface EquityPoint {
  time: number;
  balance: number;
  pnl: number;
}

export interface DailyStats {
  startingBalance: number;
  currentBalance: number;
  dailyPnl: number;
  dailyPnlPercent: number;
  totalTrades: number;
  wins: number;
  losses: number;
  ties: number;
  winRate: number;
  consecutiveLosses: number;
  consecutiveWins: number;
  currentMmStep: number;
  nextStake: number;
}

export interface TerminalLog {
  id: string;
  timestamp: number;
  level: LogLevel;
  category: "SYSTEM" | "BRIDGE" | "SIGNAL" | "ORDER" | "GUARD";
  message: string;
}

export interface ConnectionState {
  status: ConnectionStatus;
  mode: BridgeMode;
  wsUrl: string;
  accountType: AccountType;
  hasSsid: boolean;
  ssidPreview: string | null;
  hasCredentials: boolean;
  emailPreview: string | null;
  lastTestedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  demoBalance: number;
  realBalance: number;
}

export interface DashboardState {
  botStatus: BotStatus;
  circuitBreakerReason: string | null;
  connection: ConnectionState;
  strategy: StrategyConfig;
  money: MoneyManagementConfig;
  stats: DailyStats;
  assets: AssetInfo[];
  candles: Candle[];
  latestSignal: SignalSnapshot | null;
  activeTrades: TradeRecord[];
  tradeHistory: TradeRecord[];
  equityHistory: EquityPoint[];
  logs: TerminalLog[];
  secondsToNextCandle: number;
  serverTime: number;
}

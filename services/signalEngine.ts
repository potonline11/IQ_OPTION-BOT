import type { Candle, SignalSnapshot, StrategyConfig, TradeDirection } from "../src/types.js";

/**
 * Exponential Moving Average (EMA) series
 */
export function calculateEMASeries(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  result[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

/**
 * Wilder's Relative Strength Index (RSI) series
 */
export function calculateRSISeries(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period || period <= 0) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else {
      const rs = avgGain / avgLoss;
      result[i] = 100 - 100 / (1 + rs);
    }
  }
  return result;
}

export interface BollingerBandPoint {
  upper: number | null;
  middle: number | null;
  lower: number | null;
}

/**
 * Bollinger Bands (SMA period, ±stdDev)
 */
export function calculateBollingerSeries(
  values: number[],
  period: number,
  stdDevMultiplier: number
): BollingerBandPoint[] {
  const result: BollingerBandPoint[] = values.map(() => ({
    upper: null,
    middle: null,
    lower: null,
  }));

  if (values.length < period || period <= 1) return result;

  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += values[j];
    }
    const mean = sum / period;

    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sqDiffSum += diff * diff;
    }
    const stdDev = Math.sqrt(sqDiffSum / period);

    result[i] = {
      middle: mean,
      upper: mean + stdDevMultiplier * stdDev,
      lower: mean - stdDevMultiplier * stdDev,
    };
  }

  return result;
}

/**
 * Evaluates M1 Confluence on a specified candle index (typically the last CLOSED candle).
 *
 * Confluence Rules:
 * 1. Trend Filter (EMA 50 & EMA 200):
 *    - Bullish (CALL only): close > EMA50 and close > EMA200 (plus optional EMA50 > EMA200)
 *    - Bearish (PUT only):  close < EMA50 and close < EMA200 (plus optional EMA50 < EMA200)
 * 2. Pullback & Momentum:
 *    - Bollinger Bands (20, 2): Lower band touch/pierce for CALL; Upper band touch/pierce for PUT
 *    - RSI (7 or 14): Oversold (< 25) for CALL; Overbought (> 75) for PUT
 */
export function evaluateConfluence(
  candles: Candle[],
  config: StrategyConfig,
  targetIndex?: number
): SignalSnapshot | null {
  if (candles.length === 0) return null;
  const idx = targetIndex !== undefined ? targetIndex : candles.length - 1;
  if (idx < 0 || idx >= candles.length) return null;

  const closes = candles.map((c) => c.close);
  const emaFastSeries = calculateEMASeries(closes, config.emaFastPeriod);
  const emaSlowSeries = calculateEMASeries(closes, config.emaSlowPeriod);
  const rsiSeries = calculateRSISeries(closes, config.rsiPeriod);
  const bbSeries = calculateBollingerSeries(closes, config.bbPeriod, config.bbStdDev);

  const candle = candles[idx];
  const emaFast = emaFastSeries[idx];
  const emaSlow = emaSlowSeries[idx];
  const rsi = rsiSeries[idx];
  const bb = bbSeries[idx];

  let trendBias: "BULLISH" | "BEARISH" | "NEUTRAL" = "NEUTRAL";
  if (emaFast !== null && emaSlow !== null) {
    const bullishPrice = candle.close > emaFast && candle.close > emaSlow;
    const bearishPrice = candle.close < emaFast && candle.close < emaSlow;
    const bullishCross = !config.requireEmaAlignment || emaFast >= emaSlow;
    const bearishCross = !config.requireEmaAlignment || emaFast <= emaSlow;

    if (bullishPrice && bullishCross) {
      trendBias = "BULLISH";
    } else if (bearishPrice && bearishCross) {
      trendBias = "BEARISH";
    }
  }

  let bbTouch: "UPPER" | "LOWER" | "NONE" = "NONE";
  if (bb.upper !== null && bb.lower !== null) {
    if (candle.low <= bb.lower || candle.close <= bb.lower) {
      bbTouch = "LOWER";
    } else if (candle.high >= bb.upper || candle.close >= bb.upper) {
      bbTouch = "UPPER";
    }
  }

  let rsiZone: "OVERBOUGHT" | "OVERSOLD" | "NEUTRAL" = "NEUTRAL";
  if (rsi !== null) {
    if (rsi >= config.rsiOverbought) {
      rsiZone = "OVERBOUGHT";
    } else if (rsi <= config.rsiOversold) {
      rsiZone = "OVERSOLD";
    }
  }

  let signal: TradeDirection | null = null;
  let reason = "รอเงื่อนไข Confluence ครบทั้ง Trend + Bollinger + RSI";

  if (emaFast === null || emaSlow === null || rsi === null || bb.upper === null || bb.lower === null) {
    reason = `กำลังสะสมแท่งเทียน M1 (${candles.length}/${config.emaSlowPeriod} แท่ง)`;
  } else if (trendBias === "BULLISH" && bbTouch === "LOWER" && rsiZone === "OVERSOLD") {
    signal = "CALL";
    reason = `CALL Confluence: ราคาเหนือ EMA${config.emaFastPeriod}/${config.emaSlowPeriod}, แตะ BB ล่าง และ RSI(${config.rsiPeriod})=${rsi.toFixed(1)} < ${config.rsiOversold}`;
  } else if (trendBias === "BEARISH" && bbTouch === "UPPER" && rsiZone === "OVERBOUGHT") {
    signal = "PUT";
    reason = `PUT Confluence: ราคาใต้ EMA${config.emaFastPeriod}/${config.emaSlowPeriod}, แตะ BB บน และ RSI(${config.rsiPeriod})=${rsi.toFixed(1)} > ${config.rsiOverbought}`;
  } else {
    const trendText =
      trendBias === "BULLISH"
        ? "เทรนด์ขาขึ้น (กรองเฉพาะ CALL)"
        : trendBias === "BEARISH"
        ? "เทรนด์ขาลง (กรองเฉพาะ PUT)"
        : "ราคาอยู่ระหว่าง EMA50/200 (Sideways)";
    reason = `${trendText} · RSI(${config.rsiPeriod})=${rsi.toFixed(1)} · BB=${bbTouch}`;
  }

  return {
    epoch: candle.epoch,
    close: candle.close,
    high: candle.high,
    low: candle.low,
    emaFast,
    emaSlow,
    rsi,
    bbUpper: bb.upper,
    bbMiddle: bb.middle,
    bbLower: bb.lower,
    trendBias,
    bbTouch,
    rsiZone,
    signal,
    reason,
  };
}

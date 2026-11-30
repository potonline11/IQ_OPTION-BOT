import React, { useEffect, useState } from "react";
import { Save, Check } from "lucide-react";
import type { AssetInfo, StrategyConfig } from "../types";

interface StrategyPanelProps {
  strategy: StrategyConfig;
  assets: AssetInfo[];
  minPayoutPercent: number;
  onSaveStrategy: (next: StrategyConfig) => Promise<void>;
}

export const StrategyPanel: React.FC<StrategyPanelProps> = ({
  strategy,
  assets,
  minPayoutPercent,
  onSaveStrategy,
}) => {
  const [form, setForm] = useState<StrategyConfig>(strategy);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(strategy);
  }, [strategy]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveStrategy(form);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Asset & Expiration Selector */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">เลือกคู่เงินและเวลาหมดอายุ</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              รองรับทั้งคู่เงินตลาดจริง (FX / XAUUSD) และคู่เงิน OTC พร้อมตัวกรอง Payout ขั้นต่ำ {minPayoutPercent}%
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {assets.map((asset) => {
            const selected = form.assetId === asset.id;
            const lowPayout = asset.payout < minPayoutPercent;
            return (
              <button
                key={asset.id}
                type="button"
                onClick={() => setForm({ ...form, assetId: asset.id })}
                className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  selected
                    ? "bg-blue-600/15 border-blue-500 text-white"
                    : "bg-[#0B0F17] border-slate-800 hover:border-slate-700 text-slate-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{asset.label}</span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      lowPayout ? "text-rose-400" : "text-emerald-400"
                    }`}
                  >
                    {asset.payout}%
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
                  <span>{asset.isOtc ? "OTC Market" : "Spot / FX"}</span>
                  <span>{asset.price.toFixed(asset.digits)}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white">เวลาหมดอายุ (Expiration)</div>
            <div className="text-xs text-slate-400">กำหนดระยะเวลาของออเดอร์ต่อไม้ (นาที)</div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
            {([1, 2, 3, 5] as const).map((min) => (
              <button
                key={min}
                type="button"
                onClick={() => setForm({ ...form, expirationMinutes: min })}
                className={`px-4 py-1.5 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  form.expirationMinutes === min
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {min} นาที
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* M1 Confluence Rules */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-6 space-y-6">
        <div>
          <h2 className="text-base font-semibold text-white">เงื่อนไข Signal Engine (M1 Confluence)</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            ระบบฝั่ง Backend จะคำนวณอินดิเคเตอร์จากแท่งเทียน M1 และเข้าออเดอร์เมื่อครบทั้ง 3 เงื่อนไขร่วมกัน
          </p>
        </div>

        {/* 1. Trend Filter */}
        <div className="pt-4 border-t border-slate-800/80 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-amber-400">1. Trend Filter (EMA 50 & EMA 200)</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                เปิดเฉพาะ CALL เมื่อราคาปิดอยู่เหนือ EMA ทั้งสองเส้น และเปิดเฉพาะ PUT เมื่อราคาปิดอยู่ใต้ EMA
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">EMA Fast Period</label>
              <input
                type="number"
                min={5}
                max={200}
                value={form.emaFastPeriod}
                onChange={(e) => setForm({ ...form, emaFastPeriod: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">EMA Slow Period</label>
              <input
                type="number"
                min={20}
                max={300}
                value={form.emaSlowPeriod}
                onChange={(e) => setForm({ ...form, emaSlowPeriod: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-end">
              <label className="w-full flex items-center justify-between px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg cursor-pointer">
                <span className="text-xs text-slate-300">บังคับ EMA50 เรียงตัวตามเทรนด์</span>
                <input
                  type="checkbox"
                  checked={form.requireEmaAlignment}
                  onChange={(e) => setForm({ ...form, requireEmaAlignment: e.target.checked })}
                  className="w-4 h-4 accent-blue-600"
                />
              </label>
            </div>
          </div>
        </div>

        {/* 2. Pullback & Momentum */}
        <div className="pt-4 border-t border-slate-800/80 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-violet-400">
                2. Pullback & Momentum (RSI + Bollinger Bands)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                ดักจังหวะย่อตัวแตะขอบ Bollinger Bands (20, 2) พร้อมค่า RSI เข้าเขต Oversold / Overbought
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              {[7, 14].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setForm({ ...form, rsiPeriod: p })}
                  className={`px-3 py-1 rounded text-xs font-mono cursor-pointer ${
                    form.rsiPeriod === p
                      ? "bg-violet-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  RSI {p}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">RSI Period</label>
              <input
                type="number"
                min={2}
                max={50}
                value={form.rsiPeriod}
                onChange={(e) => setForm({ ...form, rsiPeriod: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">Oversold (&lt; CALL)</label>
              <input
                type="number"
                min={5}
                max={45}
                value={form.rsiOversold}
                onChange={(e) => setForm({ ...form, rsiOversold: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-emerald-400 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">Overbought (&gt; PUT)</label>
              <input
                type="number"
                min={55}
                max={95}
                value={form.rsiOverbought}
                onChange={(e) => setForm({ ...form, rsiOverbought: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-rose-400 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">BB Period</label>
              <input
                type="number"
                min={5}
                max={60}
                value={form.bbPeriod}
                onChange={(e) => setForm({ ...form, bbPeriod: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">BB StdDev</label>
              <input
                type="number"
                step="0.1"
                min={1}
                max={4}
                value={form.bbStdDev}
                onChange={(e) => setForm({ ...form, bbStdDev: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* 3. Candle Confirmation */}
        <div className="pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-blue-400">
              3. Candle Confirmation (เข้าออเดอร์วินาทีที่ :00)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              รอให้แท่งเทียน M1 ปิดสมบูรณ์แล้วส่งคำสั่งทันทีที่วินาทีที่ 00 ของแท่งถัดไป เพื่อลดสัญญาณหลอกระหว่างแท่ง
            </p>
          </div>
          <label className="flex items-center gap-2.5 px-3.5 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={form.confirmOnCandleClose}
              onChange={(e) => setForm({ ...form, confirmOnCandleClose: e.target.checked })}
              className="w-4 h-4 accent-blue-600"
            />
            <span className="text-xs font-medium text-slate-200 whitespace-nowrap">
              ยืนยันราคาปิด M1 (:00)
            </span>
          </label>
        </div>

        <div className="pt-4 border-t border-slate-800/80 flex items-center justify-end gap-3">
          {savedNotice && (
            <span className="text-xs text-emerald-400 flex items-center gap-1">
              <Check className="w-4 h-4" />
              บันทึกกลยุทธ์แล้ว
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? "กำลังบันทึก..." : "บันทึกการตั้งค่ากลยุทธ์"}</span>
          </button>
        </div>
      </div>
    </form>
  );
};

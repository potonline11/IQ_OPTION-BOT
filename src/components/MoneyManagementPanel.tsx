import React, { useEffect, useState } from "react";
import { Save, Check, RotateCcw } from "lucide-react";
import type { MoneyManagementConfig } from "../types";

interface MoneyManagementPanelProps {
  money: MoneyManagementConfig;
  currentBalance: number;
  onSaveMoney: (next: MoneyManagementConfig) => Promise<void>;
  onResetDailyStats: () => Promise<void>;
}

export const MoneyManagementPanel: React.FC<MoneyManagementPanelProps> = ({
  money,
  currentBalance,
  onSaveMoney,
  onResetDailyStats,
}) => {
  const [form, setForm] = useState<MoneyManagementConfig>(money);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(money);
  }, [money]);

  const baseStakePreview =
    form.baseAmountMode === "percent"
      ? Math.max(1, Math.round(((currentBalance * form.basePercent) / 100) * 100) / 100)
      : Math.max(1, Math.round(form.baseAmount * 100) / 100);

  // Preview 3-step progression assuming 92% payout
  const payoutRate = 0.92;
  const previewSteps = (() => {
    if (form.mode === "fixed") {
      return [baseStakePreview, baseStakePreview, baseStakePreview];
    }
    if (form.mode === "compounding") {
      const s1 = baseStakePreview;
      const s2 = Math.round((s1 + s1 * payoutRate) * 100) / 100;
      const s3 = Math.round((s2 + s2 * payoutRate) * 100) / 100;
      return [s1, s2, s3].slice(0, form.maxCompoundSteps);
    }
    const s1 = baseStakePreview;
    const s2 = Math.round(s1 * form.martingaleMultiplier * 100) / 100;
    const s3 = Math.round(s2 * form.martingaleMultiplier * 100) / 100;
    return [s1, s2, s3].slice(0, form.maxMartingaleSteps);
  })();

  const applyBudget100Preset = () => {
    setForm({
      ...form,
      startingCapital: 100,
      baseAmountMode: "fixed_usd",
      baseAmount: 2,
      basePercent: 2,
      dailyTpMode: "usd",
      dailyTpValue: 15,
      dailySlMode: "usd",
      dailySlValue: 10,
      maxConsecutiveLosses: 3,
      minPayoutPercent: 80,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveMoney(form);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Budget & Base Stake */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">การบริหารเงินทุน (Money Management)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              ค่าเริ่มต้นออกแบบมาสำหรับพอร์ต $100 (ไม้ละ $2 หรือ 2% ของพอร์ต)
            </p>
          </div>
          <button
            type="button"
            onClick={applyBudget100Preset}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
          >
            โหลดค่าแนะนำงบ $100
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-800/80">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">รูปแบบขนาดไม้เริ่มต้น</label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setForm({ ...form, baseAmountMode: "fixed_usd" })}
                className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                  form.baseAmountMode === "fixed_usd"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                จำนวนเงิน ($)
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, baseAmountMode: "percent" })}
                className={`py-1.5 rounded text-xs font-medium cursor-pointer ${
                  form.baseAmountMode === "percent"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                % ของพอร์ต
              </button>
            </div>
          </div>

          {form.baseAmountMode === "fixed_usd" ? (
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">ขนาดไม้เริ่มต้น ($ USD)</label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={form.baseAmount}
                onChange={(e) => setForm({ ...form, baseAmount: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">สัดส่วนต่อพอร์ต (%)</label>
              <input
                type="number"
                min={0.5}
                max={25}
                step="0.5"
                value={form.basePercent}
                onChange={(e) => setForm({ ...form, basePercent: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">งบประมาณเป้าหมาย (Capital $)</label>
            <input
              type="number"
              min={10}
              step="10"
              value={form.startingCapital}
              onChange={(e) => setForm({ ...form, startingCapital: Number(e.target.value) })}
              className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* 3 Modes of Money Management */}
        <div className="pt-4 border-t border-slate-800/80 space-y-4">
          <div className="text-sm font-medium text-white">เลือกรูปแบบการเดินเงิน</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setForm({ ...form, mode: "fixed" })}
              className={`p-4 rounded-lg border text-left transition-colors cursor-pointer ${
                form.mode === "fixed"
                  ? "bg-blue-600/15 border-blue-500 text-white"
                  : "bg-[#0B0F17] border-slate-800 hover:border-slate-700 text-slate-300"
              }`}
            >
              <div className="text-sm font-semibold">1. Fixed Amount</div>
              <p className="text-xs text-slate-400 mt-1">
                ออกไม้เท่ากันทุกออเดอร์ ความเสี่ยงต่ำที่สุด ไม่ทบไม้
              </p>
            </button>

            <button
              type="button"
              onClick={() => setForm({ ...form, mode: "compounding" })}
              className={`p-4 rounded-lg border text-left transition-colors cursor-pointer ${
                form.mode === "compounding"
                  ? "bg-blue-600/15 border-blue-500 text-white"
                  : "bg-[#0B0F17] border-slate-800 hover:border-slate-700 text-slate-300"
              }`}
            >
              <div className="text-sm font-semibold">2. Compounding</div>
              <p className="text-xs text-slate-400 mt-1">
                ทบกำไรเมื่อชนะ (All-in กำไร+ทุน) สูงสุด 3 ชั้น แล้วรีเซ็ต
              </p>
            </button>

            <button
              type="button"
              onClick={() => setForm({ ...form, mode: "martingale" })}
              className={`p-4 rounded-lg border text-left transition-colors cursor-pointer ${
                form.mode === "martingale"
                  ? "bg-blue-600/15 border-blue-500 text-white"
                  : "bg-[#0B0F17] border-slate-800 hover:border-slate-700 text-slate-300"
              }`}
            >
              <div className="text-sm font-semibold">3. Limited Martingale</div>
              <p className="text-xs text-slate-400 mt-1">
                ทบเมื่อแพ้คูณ 2.2x จำกัดสูงสุด 2–3 ไม้ เพื่อป้องกันพอร์ตแตก
              </p>
            </button>
          </div>

          {form.mode === "compounding" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">จำนวนชั้น Compounding สูงสุด (ไม่เกิน 3)</label>
                <select
                  value={form.maxCompoundSteps}
                  onChange={(e) => setForm({ ...form, maxCompoundSteps: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white"
                >
                  <option value={2}>2 ชั้น</option>
                  <option value={3}>3 ชั้น (แนะนำ)</option>
                </select>
              </div>
            </div>
          )}

          {form.mode === "martingale" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">ตัวคูณเมื่อแพ้ (Multiplier)</label>
                <input
                  type="number"
                  step="0.1"
                  min={1.5}
                  max={3.5}
                  value={form.martingaleMultiplier}
                  onChange={(e) => setForm({ ...form, martingaleMultiplier: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">จำกัดจำนวนไม้ทบสูงสุด</label>
                <select
                  value={form.maxMartingaleSteps}
                  onChange={(e) =>
                    setForm({ ...form, maxMartingaleSteps: Number(e.target.value) as 2 | 3 })
                  }
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white"
                >
                  <option value={2}>สูงสุด 2 ไม้</option>
                  <option value={3}>สูงสุด 3 ไม้</option>
                </select>
              </div>
            </div>
          )}

          {/* Progression Preview Strip */}
          <div className="p-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-400">ตัวอย่างลำดับขนาดไม้ (คำนวณที่ Payout 92%):</span>
            <div className="flex items-center gap-3 font-mono tabular-nums">
              {previewSteps.map((amt, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <span className="text-slate-600">→</span>}
                  <span className="text-white font-semibold">
                    ไม้ {i + 1}: ${amt.toFixed(2)}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Circuit Breaker Safety Guards */}
      <div className="bg-[#111824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white">ระบบ Circuit Breaker ป้องกันพอร์ตแตก</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            บอทจะสั่งหยุดตัวเองทันทีโดยอัตโนมัติหากเข้าเงื่อนไขข้อใดข้อหนึ่งด้านล่าง
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-800/80">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Daily Take Profit (เป้าหมายกำไร)</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                step="1"
                value={form.dailyTpValue}
                onChange={(e) => setForm({ ...form, dailyTpValue: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-emerald-400"
              />
              <select
                value={form.dailyTpMode}
                onChange={(e) =>
                  setForm({ ...form, dailyTpMode: e.target.value as "usd" | "percent" })
                }
                className="px-2.5 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-white"
              >
                <option value="usd">$</option>
                <option value="percent">%</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Daily Stop Loss (จุดตัดขาดทุน)</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                step="1"
                value={form.dailySlValue}
                onChange={(e) => setForm({ ...form, dailySlValue: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-rose-400"
              />
              <select
                value={form.dailySlMode}
                onChange={(e) =>
                  setForm({ ...form, dailySlMode: e.target.value as "usd" | "percent" })
                }
                className="px-2.5 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-white"
              >
                <option value="usd">$</option>
                <option value="percent">%</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">แพ้ติดต่อกันสูงสุด (ไม้)</label>
            <input
              type="number"
              min={1}
              max={10}
              value={form.maxConsecutiveLosses}
              onChange={(e) => setForm({ ...form, maxConsecutiveLosses: Number(e.target.value) })}
              className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Payout ขั้นต่ำที่อนุญาต (%)</label>
            <input
              type="number"
              min={50}
              max={95}
              value={form.minPayoutPercent}
              onChange={(e) => setForm({ ...form, minPayoutPercent: Number(e.target.value) })}
              className="w-full px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono tabular-nums text-amber-400"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onResetDailyStats}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>รีเซ็ตสถิติ PnL รายวัน</span>
          </button>

          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="text-xs text-emerald-400 flex items-center gap-1">
                <Check className="w-4 h-4" />
                บันทึกสำเร็จ
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? "กำลังบันทึก..." : "บันทึกการตั้งค่าเงินทุน"}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};

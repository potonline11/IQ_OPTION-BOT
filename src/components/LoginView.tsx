import React, { useState } from "react";
import { Lock, ShieldCheck, AlertCircle, ArrowRight } from "lucide-react";

interface LoginViewProps {
  configured: boolean;
  envConfigured: boolean;
  onAuthenticated: (token: string, username: string) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  configured,
  envConfigured,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetupMode = !configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetupMode && password !== confirmPassword) {
      setError("รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน");
      return;
    }

    setLoading(true);
    try {
      const endpoint = isSetupMode ? "/api/auth/setup" : "/api/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "การยืนยันตัวตนไม่สำเร็จ");
      }
      onAuthenticated(data.token, data.username);
    } catch (err: any) {
      setError(err.message || "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#111824] border border-slate-800 rounded-xl p-8">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              {isSetupMode ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <span className="text-xl font-bold tracking-tight text-white">PocketQuant</span>
          </div>
          <h1 className="text-lg font-semibold text-white">
            {isSetupMode ? "ตั้งค่าผู้ดูแลระบบครั้งแรก" : "เข้าสู่ระบบควบคุมบอทเทรด"}
          </h1>
          <p className="text-sm text-slate-400 mt-1 leading-relaxed">
            {isSetupMode
              ? "กำหนดชื่อผู้ใช้และรหัสผ่านสำหรับป้องกันการเข้าถึง Dashboard (หรือตั้งค่า DASHBOARD_USERNAME / DASHBOARD_PASSWORD ในไฟล์ .env เมื่อรันบน VPS)"
              : "กรุณายืนยันตัวตนเพื่อเข้าถึงหน้าควบคุม Pocket Option Auto Trader"}
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-sm text-rose-300">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-username" className="block text-xs font-medium text-slate-300 mb-1.5">
              ชื่อผู้ใช้ (Username)
            </label>
            <input
              id="auth-username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
              รหัสผ่าน (Password)
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={isSetupMode ? 6 : 1}
              autoComplete={isSetupMode ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSetupMode ? "อย่างน้อย 6 ตัวอักษร" : "••••••••"}
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono"
            />
          </div>

          {isSetupMode && (
            <div>
              <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-300 mb-1.5">
                ยืนยันรหัสผ่าน (Confirm Password)
              </label>
              <input
                id="auth-confirm"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="กรอกรหัสผ่านอีกครั้ง"
                className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>
              {loading
                ? "กำลังตรวจสอบ..."
                : isSetupMode
                ? "บันทึกและเข้าสู่ระบบ"
                : "เข้าสู่ระบบ Dashboard"}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-800/80 text-xs text-slate-500 flex items-center justify-between">
          <span>{envConfigured ? "Auth Source: .env Variables" : "Auth Source: Server Hash"}</span>
          <span className="font-mono tabular-nums">VPS Port 3020 Ready</span>
        </div>
      </div>
    </div>
  );
};

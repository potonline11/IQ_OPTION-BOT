import express, { type Request, type Response, type NextFunction } from "express";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import { WebSocketServer, WebSocket as WS } from "ws";
import { PocketOptionBridge } from "./services/pocketOptionBridge.js";
import { BotManager } from "./services/botManager.js";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3020;
const HOST = process.env.HOST || "0.0.0.0";

app.use(express.json({ limit: "1mb" }));

// Initialize Pocket Option Bridge & Bot Manager (Live WebSocket + Mock Simulation)
const initialMode = process.env.POCKET_OPTION_MODE === "live" ? "live" : "mock";

const bridge = new PocketOptionBridge({
  mode: initialMode,
  wsUrl: process.env.POCKET_OPTION_WS_URL,
});

const botManager = new BotManager(bridge);

// ==================== AUTH MIDDLEWARE ====================

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  return auth.slice(7).trim();
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const verified = botManager.verifyToken(token);
  if (!verified) {
    return res.status(401).json({ error: "Unauthorized: กรุณาเข้าสู่ระบบก่อนใช้งาน" });
  }
  (req as any).user = verified;
  next();
}

// ==================== HEALTH CHECK ROUTE (cron-job.org / Koyeb / Railway) ====================

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    uptime: process.uptime(),
    botStatus: bridge.status,
  });
});

// ==================== AUTH ROUTES ====================

app.get("/api/auth/status", (req, res) => {
  const token = extractBearerToken(req);
  const verified = botManager.verifyToken(token);
  res.json({
    configured: botManager.isAuthConfigured(),
    envConfigured: botManager.isEnvAuthConfigured(),
    authenticated: Boolean(verified),
    username: verified?.username || null,
  });
});

app.post("/api/auth/setup", (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "กรุณาระบุชื่อผู้ใช้และรหัสผ่าน" });
    }
    const result = botManager.claimFirstRunAdmin(username, password);
    res.json({ ok: true, token: result.token, username: result.username });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "ตั้งค่าผู้ดูแลระบบไม่สำเร็จ" });
  }
});

app.post("/api/auth/login", (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "กรุณาระบุชื่อผู้ใช้และรหัสผ่าน" });
    }
    const result = botManager.verifyLogin(username, password);
    res.json({ ok: true, token: result.token, username: result.username });
  } catch (err: any) {
    res.status(401).json({ error: err.message || "เข้าสู่ระบบไม่สำเร็จ" });
  }
});

app.post("/api/auth/logout", (req, res) => {
  const token = extractBearerToken(req);
  botManager.revokeToken(token);
  res.json({ ok: true });
});

// ==================== PROTECTED DASHBOARD ROUTES ====================

app.get("/api/state", requireAuth, (_req, res) => {
  res.json(botManager.getDashboardState());
});

app.post("/api/connection/connect", requireAuth, async (req, res) => {
  try {
    const { ssid, accountType, mode, wsUrl } = req.body || {};
    const conn = await bridge.connect({ ssid, accountType, mode, wsUrl });
    botManager.syncBalanceFromBridge();
    res.json({ ok: true, connection: conn, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "เชื่อมต่อ Pocket Option ไม่สำเร็จ" });
  }
});

app.post("/api/connection/disconnect", requireAuth, async (_req, res) => {
  if (botManager.getDashboardState().botStatus === "running") {
    botManager.stopBot();
  }
  const conn = await bridge.disconnect();
  res.json({ ok: true, connection: conn, state: botManager.getDashboardState() });
});

app.post("/api/connection/test", requireAuth, async (_req, res) => {
  try {
    const result = await bridge.testConnection();
    res.json({ ...result, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/connection/account-type", requireAuth, (req, res) => {
  const { accountType } = req.body || {};
  const conn = bridge.setAccountType(accountType);
  botManager.syncBalanceFromBridge();
  res.json({ ok: true, connection: conn, state: botManager.getDashboardState() });
});

app.post("/api/connection/mode", requireAuth, async (req, res) => {
  try {
    const { mode, ssid, accountType, wsUrl } = req.body || {};
    if (botManager.getDashboardState().botStatus === "running" && mode !== bridge.mode) {
      botManager.stopBot();
    }
    const conn = await bridge.setMode(mode, { ssid, accountType, wsUrl });
    botManager.syncBalanceFromBridge();
    res.json({ ok: true, connection: conn, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err.message || "สลับโหมดเชื่อมต่อไม่สำเร็จ",
      state: botManager.getDashboardState(),
    });
  }
});



// ==================== BOT CONTROL ROUTES ====================

app.post("/api/bot/start", requireAuth, (_req, res) => {
  try {
    botManager.startBot();
    res.json({ ok: true, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(400).json({ error: err.message, state: botManager.getDashboardState() });
  }
});

app.post("/api/bot/stop", requireAuth, (_req, res) => {
  botManager.stopBot();
  res.json({ ok: true, state: botManager.getDashboardState() });
});

app.post("/api/bot/emergency-stop", requireAuth, (_req, res) => {
  botManager.emergencyStop();
  res.json({ ok: true, state: botManager.getDashboardState() });
});

app.post("/api/bot/reset-guard", requireAuth, (_req, res) => {
  botManager.resetCircuitBreaker();
  res.json({ ok: true, state: botManager.getDashboardState() });
});

app.post("/api/bot/reset-daily", requireAuth, (_req, res) => {
  botManager.resetDailyStats();
  res.json({ ok: true, state: botManager.getDashboardState() });
});

// ==================== STRATEGY & MONEY CONFIG ROUTES ====================

app.post("/api/config/strategy", requireAuth, (req, res) => {
  try {
    const updated = botManager.updateStrategy(req.body || {});
    res.json({ ok: true, strategy: updated, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/api/config/money", requireAuth, (req, res) => {
  try {
    const updated = botManager.updateMoneyConfig(req.body || {});
    res.json({ ok: true, money: updated, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ==================== MOCK TEST & LOG/EXPORT ROUTES ====================

app.post("/api/mock/trigger-signal", requireAuth, async (req, res) => {
  try {
    const direction = req.body?.direction === "PUT" ? "PUT" : "CALL";
    await botManager.simulateMockConfluenceTrade(direction);
    res.json({ ok: true, state: botManager.getDashboardState() });
  } catch (err: any) {
    res.status(400).json({ error: err.message, state: botManager.getDashboardState() });
  }
});

app.post("/api/mock/set-payout", requireAuth, (req, res) => {
  const { assetId, payout } = req.body || {};
  const updated = bridge.setMockPayout(String(assetId || ""), Number(payout));
  if (!updated) {
    return res.status(404).json({ error: "ไม่พบคู่เงินที่ระบุ" });
  }
  if (botManager.getDashboardState().botStatus === "running") {
    botManager.checkCircuitBreakers();
  }
  res.json({ ok: true, asset: updated, state: botManager.getDashboardState() });
});

app.delete("/api/logs", requireAuth, (_req, res) => {
  botManager.clearLogs();
  res.json({ ok: true, state: botManager.getDashboardState() });
});

app.get("/api/trades/export", requireAuth, (_req, res) => {
  const csv = botManager.getTradesCsv();
  const dateStr = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="pocket_option_trades_${dateStr}.csv"`
  );
  res.send("\uFEFF" + csv);
});

// ==================== SERVER & WEBSOCKET STARTUP ====================

async function startServer() {
  const isBundledCjs = typeof __filename === "string" && __filename.endsWith(".cjs");
  const isProd = process.env.NODE_ENV === "production" || isBundledCjs;
  const distCandidates = [
    path.resolve(process.cwd(), "dist"),
    path.resolve(process.cwd()),
    typeof __dirname === "string" ? __dirname : process.cwd(),
  ];
  const distPath =
    distCandidates.find((dir) => fs.existsSync(path.join(dir, "index.html"))) ||
    path.resolve(process.cwd(), "dist");

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`PocketQuant Auto Trader Server listening on http://${HOST}:${PORT}`);
  });

  // Real-time authenticated WebSocket feed
  const wss = new WebSocketServer({ noServer: true });
  const authedClients = new Set<WS>();

  const broadcast = (payload: any) => {
    const encoded = JSON.stringify(payload);
    for (const client of authedClients) {
      if (client.readyState === WS.OPEN) {
        client.send(encoded);
      }
    }
  };

  botManager.on("stateChanged", (state) => {
    broadcast({ type: "state", data: state });
  });

  botManager.on("tickUpdate", (tick) => {
    broadcast({ type: "tick", data: tick });
  });

  wss.on("connection", (ws) => {
    authedClients.add(ws);
    ws.send(JSON.stringify({ type: "state", data: botManager.getDashboardState() }));

    ws.on("close", () => {
      authedClients.delete(ws);
    });

    ws.on("error", () => {
      authedClients.delete(ws);
    });
  });

  server.on("upgrade", (request, socket, head) => {
    const rawUrl = request.url || "";
    if (!rawUrl.startsWith("/ws")) return;

    const urlObj = new URL(rawUrl, `http://${HOST}:${PORT}`);
    const token = urlObj.searchParams.get("token");
    const verified = botManager.verifyToken(token);

    if (!verified) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  });
}

startServer();

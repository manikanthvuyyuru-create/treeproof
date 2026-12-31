import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";

import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/users.js";
import projectRoutes from "./routes/projects.js";
import siteRoutes from "./routes/sites.js";
import treeRoutes from "./routes/trees.js";
import inspectionRoutes from "./routes/inspections.js";
import taskRoutes from "./routes/tasks.js";
import uploadRoutes from "./routes/uploads.js";
import analyticsRoutes from "./routes/analytics.js";
import reportRoutes from "./routes/reports.js";
import notificationRoutes from "./routes/notifications.js";
import { ensureCsrfCookie, csrfTokenHandler, requireCsrf } from "./middleware/csrf.js";
import { notFound, errorHandler } from "./middleware/errors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:3000";
const extraConnectSrc = (process.env.CSP_CONNECT_SRC || "").split(",").map(s => s.trim()).filter(Boolean);
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://unpkg.com", "https://cdn.jsdelivr.net"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com", "https://cdn.jsdelivr.net"],
      imgSrc: ["'self'", "data:", "blob:", "https://res.cloudinary.com", "https://*.tile.openstreetmap.org", "https://unpkg.com"],
      connectSrc: ["'self'", ...extraConnectSrc],
      fontSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'self'"],
      formAction: ["'self'"]
    }
  },
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));
const allowedOrigins = clientOrigin.split(",").map(s => s.trim()).filter(Boolean);
app.use(cors({
  origin(origin, cb) {
    // allow same-origin (no Origin header) and configured client origins
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(null, false);
  },
  credentials: true
}));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(ensureCsrfCookie);

const limiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  max: Number(process.env.RATE_LIMIT_MAX || 300),
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/", limiter);

// Stricter rate limit on credential endpoints in production (configurable via AUTH_RATE_LIMIT_MAX)
const authLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || (process.env.NODE_ENV === "production" ? 50 : 1000)),
  standardHeaders: true,
  legacyHeaders: false
});
app.use([
  "/api/v1/auth/login", "/api/v1/auth/verify-login", "/api/v1/auth/resend-login-code",
  "/api/v1/auth/register", "/api/v1/auth/forgot-password", "/api/v1/auth/reset-password",
  "/api/v1/auth/send-verification-code"
], authLimiter);

app.get("/api/v1/health", (req, res) => res.json({ success: true, message: "ok", data: { status: "up" } }));
app.get("/api/v1/auth/csrf", csrfTokenHandler);

// CSRF protection for state-changing API requests (cookie-auth)
app.use("/api/v1", requireCsrf);

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/projects", projectRoutes);
app.use("/api/v1/sites", siteRoutes);
app.use("/api/v1/trees", treeRoutes);
app.use("/api/v1/inspections", inspectionRoutes);
app.use("/api/v1/tasks", taskRoutes);
app.use("/api/v1/uploads", uploadRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/reports", reportRoutes);
app.use("/api/v1/notifications", notificationRoutes);

// Serve frontend for convenience (same-origin in dev when using backend port)
const frontendDir = path.resolve(__dirname, "../../frontend");
app.use(express.static(frontendDir));
// SPA-like fallback for direct page loads is not needed (multi-page), but serve index.
app.get("/", (req, res) => res.sendFile(path.join(frontendDir, "index.html")));

app.use("/api", notFound);
app.use(errorHandler);

export default app;

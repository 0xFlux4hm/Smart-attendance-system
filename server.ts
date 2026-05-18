import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const PORT = 3000;

async function startServer() {
  const app = express();

  // Basic Security
  app.use(helmet({
    contentSecurityPolicy: false, // Standard CSP can interfere with Vite during dev
  }));
  app.use(express.json());

  // Rate Limiting
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    standardHeaders: true,
    legacyHeaders: false,
  });

  // API Routes
  app.use('/api/', apiLimiter);

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Verify Scanning QR
  // This endpoint verifies the QR signature and returns a temporary token for attendance
  app.post('/api/attendance/verify-qr', (req, res) => {
    const { sessionId, qrHash, timestamp, lecturerId } = req.body;

    if (!sessionId || !qrHash || !timestamp || !lecturerId) {
      return res.status(400).json({ error: 'Missing parameters' });
    }

    // Verify time window (rolling QR)
    const now = Date.now();
    const scanTime = parseInt(timestamp);
    const windowSeconds = 25; // 20s + 5s grace

    if (now - scanTime > windowSeconds * 1000) {
      return res.status(403).json({ error: 'QR code expired' });
    }

    // Verify HMAC
    const secret = process.env.QR_HMAC_SECRET || 'fallback_secret';
    const expectedHash = crypto
      .createHmac('sha256', secret)
      .update(`${sessionId}:${timestamp}:${lecturerId}`)
      .digest('hex');

    if (qrHash !== expectedHash) {
      return res.status(403).json({ error: 'Invalid QR signature: tampering detected' });
    }

    // If valid, return a signature that the student can use to write to Firestore
    // This signature proves the server verified the QR
    const serverTimestamp = Date.now();
    const verificationPayload = {
      sessionId,
      studentId: 'verify-later', // We'll verify the student's identity on firestore via rules
      verifiedAt: serverTimestamp,
    };

    const serverSignature = crypto
      .createHmac('sha256', secret)
      .update(`${sessionId}:${serverTimestamp}`)
      .digest('hex');

    res.json({ 
      status: 'verified',
      serverTimestamp,
      serverSignature
    });
  });

  // Role verification (Extra layer)
  app.post('/api/auth/verify-role', async (req, res) => {
    // In a real app, we'd use firebase-admin to check the custom claims or firestore
    // For now, we trust the client's token for the UI, but critical actions check firestore
    res.json({ status: 'ok' });
  });

  // Vite middleware
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Sentinel Attend] Operational on http://localhost:${PORT}`);
    console.log(`[Security] Mode: ${isProd ? 'Production' : 'Development'}`);
  });
}

startServer().catch((err) => {
  console.error('[Critical] Server failed to start:', err);
  process.exit(1);
});

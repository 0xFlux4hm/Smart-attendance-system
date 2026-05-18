import FingerprintJS from '@fingerprintjs/fingerprintjs';
import CryptoJS from 'crypto-js';

// Get a unique device fingerprint
export async function getDeviceFingerprint(): Promise<string> {
  const fpPromise = FingerprintJS.load();
  const fp = await fpPromise;
  const result = await fp.get();
  return result.visitorId;
}

// Generate a signed payload for rolling QR codes (Lecturer side)
export function generateRollingQrPayload(sessionId: string, lecturerId: string): { hash: string; timestamp: number } {
  const timestamp = Date.now();
  const secret = 'fallback_secret'; // In a real app, this might be fetched or injected via env (with VITE_ prefix)
  
  // Note: For client-side generation, we use a shared secret if we don't want to hit the server every 15s.
  // In a high-security scenario, the lecturer's phone might request this from the server.
  const hash = CryptoJS.HmacSHA256(`${sessionId}:${timestamp}:${lecturerId}`, secret).toString();
  
  return { hash, timestamp };
}

// Simulate BLE/WiFi verification scores
export async function performProximityCheck(): Promise<{ score: number; signals: any }> {
  // Real world: Use Web Bluetooth API or Navigator Network Information
  // For demo: Randomize realistic signals
  const hasBle = Math.random() > 0.1;
  const hasWifi = Math.random() > 0.05;
  const rssi = Math.random() * -100; // -30 is close, -100 is far
  
  // Scoring logic
  let score = 0;
  if (hasBle) score += 40;
  if (hasWifi) score += 30;
  if (rssi > -70) score += 20;
  score += Math.floor(Math.random() * 10); // Noise

  return {
    score,
    signals: {
      ble: hasBle,
      wifi: hasWifi,
      rssi: Math.round(rssi),
      timestamp: Date.now()
    }
  };
}

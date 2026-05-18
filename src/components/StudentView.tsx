import React, { useState, useEffect } from 'react';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { auth, db } from '../lib/firebase';
import { collection, query, where, getDocs, addDoc, serverTimestamp, doc, getDoc } from 'firebase/firestore';
import { Scan, History, Info, Wifi, Bluetooth, CheckCircle2, XCircle, Loader2, MapPin, Calendar, Clock, BookOpen, Terminal, Shield } from 'lucide-react';
import { getDeviceFingerprint, performProximityCheck } from '../lib/security';
import { motion, AnimatePresence } from 'motion/react';

declare global {
  interface Navigator {
    bluetooth: any;
  }
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errorCode = (error as any)?.code || 'unknown';

  const errInfo = {
    error: errorMessage,
    code: errorCode,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
    operationType,
    path
  };
  console.error('Firestore Error Detailed:', errInfo);
  throw new Error(`FirestoreError|${operationType}|${path}|${errorCode}`);
}

export default function StudentView({ user, forcedTab }: { user: any, forcedTab?: 'scan' | 'history' }) {
  const [activeTab, setActiveTab] = useState<'scan' | 'history'>('scan');

  useEffect(() => {
    if (forcedTab) setActiveTab(forcedTab);
  }, [forcedTab]);
  const [scanning, setScanning] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [verificationLoading, setVerificationLoading] = useState(false);
  const [awaitingBluetooth, setAwaitingBluetooth] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);

  const scannerRef = React.useRef<Html5QrcodeScanner | null>(null);

  useEffect(() => {
    let isMounted = true;
    
    if (activeTab === 'scan' && scanning) {
       // Small delay to ensure the DOM element id="reader" is actually rendered
       const timeoutId = setTimeout(() => {
         if (!isMounted) return;
         
         const element = document.getElementById("reader");
         if (!element) {
           console.warn("QR Scanner: 'reader' element not found in DOM yet.");
           return;
         }

         try {
           const scanner = new Html5QrcodeScanner("reader", { fps: 10, qrbox: 250 }, false);
           scannerRef.current = scanner;
           scanner.render(onScanSuccess, onScanError);
         } catch (err) {
           console.error("QR Scanner initialization error:", err);
         }
       }, 300);

       return () => {
         isMounted = false;
         clearTimeout(timeoutId);
         if (scannerRef.current) {
           scannerRef.current.clear().catch(err => {
             console.warn("QR Scanner cleanup error:", err);
           });
           scannerRef.current = null;
         }
       };
    }
  }, [scanning, activeTab]);

  useEffect(() => {
      fetchHistory();
  }, [user.uid]);

  const fetchHistory = async () => {
    try {
      const q = query(collection(db, 'attendance'), where('studentId', '==', user.uid));
      const snap = await getDocs(q);
      setHistory(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'attendance');
    }
  };

  const onScanSuccess = async (decodedText: string) => {
    setScanning(false);
    setVerificationLoading(true);
    setResults(null);

    try {
      const [sessionId, timestamp, lecturerId, qrHash] = decodedText.split(':');
      if (!sessionId || !qrHash) throw new Error("Invalid attendance code format.");

      // Fetch session to check requirements
      const sessionSnap = await getDoc(doc(db, 'sessions', sessionId));
      if (!sessionSnap.exists()) throw new Error("Session no longer active or invalid.");
      const sessionData = sessionSnap.data();

      const fingerprint = await getDeviceFingerprint();
      const proximity = await performProximityCheck();

      const response = await fetch('/api/attendance/verify-qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, qrHash, timestamp, lecturerId })
      });

      const serverRes = await response.json();
      if (!response.ok) throw new Error(serverRes.error || "Verification failed on server.");

      // If Bluetooth is required, we pause here
      if (sessionData.bluetoothRequired) {
        setAwaitingBluetooth({
          sessionId,
          lecturerId,
          fingerprint,
          proximity,
          serverRes,
          courseCode: sessionData.courseCode // Optional
        });
        setVerificationLoading(false);
        return;
      }

      await finalizeAttendance(sessionId, lecturerId, proximity, fingerprint, serverRes.serverSignature);
    } catch (err: any) {
      handleFinalError(err);
    } finally {
      if (!awaitingBluetooth) setVerificationLoading(false);
    }
  };

  const finalizeAttendance = async (sessionId: string, lecturerId: string, proximity: any, fingerprint: string, signature: string, bluetoothRequired: boolean = false) => {
    let status = proximity.score > 60 ? 'approved' : 'flagged';

    // Strict Proximity Check: If Bluetooth is required, ensure student is within ~10-15m (RSSI > -80)
    // RSSI -80 is a standard threshold for "reasonable proximity" in classroom settings
    if (bluetoothRequired && proximity.signals.rssi < -80) {
      status = 'flagged';
    }
    
    try {
      await addDoc(collection(db, 'attendance'), {
        studentId: user.uid,
        lecturerId,
        sessionId,
        timestamp: serverTimestamp(),
        status,
        confidenceScore: proximity.score,
        deviceFingerprint: fingerprint,
        signals: proximity.signals,
        verificationProof: signature,
        bluetoothVerified: bluetoothRequired
      });
      setResults({ status, score: proximity.score, signals: proximity.signals });
      fetchHistory();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'attendance');
    }
  };

  const handleFinalError = (err: any) => {
    if (err.message?.startsWith('FirestoreError|')) {
      const [, op, path, code] = err.message.split('|');
      setResults({ error: `Access Denied: ${op} on ${path} (Code: ${code})` });
    } else {
      setResults({ error: err.message });
    }
  };

  const verifyBluetooth = async () => {
    if (!awaitingBluetooth) return;
    setVerificationLoading(true);
    
    try {
      // Real Web Bluetooth Call
      if (!navigator.bluetooth) {
        throw new Error("Integrated Bluetooth is not supported in this browser or environment.");
      }

      // We look for any device. In a real production app, 
      // the lecturer's device would advertise a specific Service UUID.
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true
      });

      if (device) {
        await finalizeAttendance(
          awaitingBluetooth.sessionId,
          awaitingBluetooth.lecturerId,
          awaitingBluetooth.proximity,
          awaitingBluetooth.fingerprint,
          awaitingBluetooth.serverRes.serverSignature,
          true // bluetoothRequired was true
        );
        setAwaitingBluetooth(null);
      }
    } catch (err: any) {
      if (err.name === 'NotFoundError') {
        // User cancelled or no device found
        return; 
      }
      handleFinalError(err);
    } finally {
      setVerificationLoading(false);
    }
  };

  const onScanError = (err: any) => {};

  return (
    <div className="space-y-8">
      {/* View Switcher */}
      <div className="flex bg-slate-100 p-1 rounded-xl w-fit mx-auto shadow-sm border border-slate-200">
        <button 
          onClick={() => setActiveTab('scan')}
          className={`flex items-center gap-2 px-8 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'scan' ? 'bg-white text-uni-navy shadow-sm' : 'text-uni-text-muted hover:text-white'}`}
        >
          <Scan className="w-3.5 h-3.5" /> Mark Attendance
        </button>
        <button 
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-2 px-8 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${activeTab === 'history' ? 'bg-white text-uni-navy shadow-sm' : 'text-uni-text-muted hover:text-white'}`}
        >
          <History className="w-3.5 h-3.5" /> My History
        </button>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'scan' ? (
          <motion.div 
            key="scan"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="portal-card p-6 sm:p-12 bg-white shadow-sm border border-slate-100"
          >
            {!scanning && !verificationLoading && !results && (
              <div className="text-center py-16">
                <div className="w-24 h-24 bg-slate-50 rounded-[2.5rem] border border-slate-100 mx-auto flex items-center justify-center mb-8 shadow-sm">
                  <Scan className="w-10 h-10 text-uni-navy" />
                </div>
                <h3 className="text-3xl font-bold text-uni-navy mb-4 tracking-tight uppercase">Attendance Check-In</h3>
                <p className="text-uni-text-muted text-sm max-w-xs mx-auto mb-12 leading-relaxed font-medium">
                  Scan the secure QR code displayed by your lecturer to record your attendance for this session.
                </p>
                <button 
                  onClick={() => setScanning(true)}
                  className="btn-primary w-full max-w-xs h-16 shadow-lg shadow-uni-navy/10"
                >
                  Start QR Scanner
                </button>
              </div>
            )}

            {scanning && (
              <div className="max-w-md mx-auto">
                <div id="reader" className="overflow-hidden rounded-[2rem] border-4 border-uni-navy bg-slate-50 shadow-lg mb-8"></div>
                
                <div className="flex flex-col gap-4">
                  <div className="p-4 bg-slate-50 border border-slate-100 rounded-2xl flex items-center gap-3">
                    <Loader2 className="w-4 h-4 text-uni-navy animate-spin" />
                    <span className="text-xs font-bold text-uni-navy uppercase tracking-wider">Searching for QR code...</span>
                  </div>
                  <button 
                     onClick={() => setScanning(false)}
                     className="w-full py-4 text-red-600 font-bold text-xs uppercase tracking-wider hover:bg-red-50 rounded-2xl transition-all border border-slate-100"
                  >
                    Cancel Scan
                  </button>
                </div>
              </div>
            )}

            {awaitingBluetooth && (
              <div className="text-center py-16 animate-in fade-in zoom-in duration-500">
                <div className="w-24 h-24 bg-uni-accent/10 rounded-[2.5rem] border border-uni-accent/20 mx-auto flex items-center justify-center mb-8 shadow-sm">
                  <Bluetooth className="w-10 h-10 text-uni-accent animate-pulse" />
                </div>
                <h3 className="text-3xl font-bold text-uni-navy mb-4 tracking-tight uppercase">Verify Proximity</h3>
                <p className="text-uni-text-muted text-sm max-w-xs mx-auto mb-10 leading-relaxed font-medium">
                  This session requires Bluetooth verification to ensure you are physically present in the lecture hall.
                </p>
                <div className="space-y-4 max-w-xs mx-auto">
                  <button 
                    onClick={verifyBluetooth}
                    className="btn-primary w-full h-16 shadow-lg shadow-uni-accent/20 bg-uni-accent hover:bg-uni-accent-dark flex items-center justify-center gap-3"
                  >
                    <Bluetooth className="w-5 h-5" /> Confirm Proximity
                  </button>
                  <button 
                    onClick={() => setAwaitingBluetooth(null)}
                    className="w-full py-3 text-uni-text-muted font-bold text-xs uppercase tracking-wider hover:text-uni-navy"
                  >
                    Cancel
                  </button>
                </div>
                <div className="mt-12 flex items-center justify-center gap-2 text-[10px] font-bold text-uni-text-muted uppercase">
                  <Shield className="w-3.5 h-3.5" /> Secure BLE Verification Active
                </div>
              </div>
            )}

            {verificationLoading && (
              <div className="text-center py-20 flex flex-col items-center">
                <div className="relative mb-12">
                   <Loader2 className="w-20 h-20 text-uni-navy animate-spin" />
                </div>
                <h3 className="text-2xl font-bold text-uni-navy mb-6 uppercase tracking-tight">Verifying Presence</h3>
                <div className="flex flex-wrap justify-center gap-6">
                  <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl">
                    <Bluetooth className="w-3.5 h-3.5 text-uni-accent" />
                    <span className="text-[10px] font-bold text-uni-navy uppercase">Bluetooth Poximity</span>
                  </div>
                  <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl">
                    <Wifi className="w-3.5 h-3.5 text-uni-accent" />
                    <span className="text-[10px] font-bold text-uni-navy uppercase">Network Scan</span>
                  </div>
                  <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl">
                    <MapPin className="w-3.5 h-3.5 text-uni-accent" />
                    <span className="text-[10px] font-bold text-uni-navy uppercase">Location Verification</span>
                  </div>
                </div>
              </div>
            )}

            {results && (
              <div className="text-center py-16">
                {results.status === 'approved' && (
                  <div className="animate-in zoom-in duration-500">
                    <div className="w-28 h-28 bg-green-50 border border-green-100 rounded-[2.5rem] flex items-center justify-center mx-auto mb-8 shadow-sm">
                      <CheckCircle2 className="w-14 h-14 text-green-600" />
                    </div>
                    <h3 className="text-3xl font-bold text-uni-navy mb-4 uppercase tracking-tight">Verification Success</h3>
                    <p className="text-uni-text-muted text-sm leading-relaxed max-w-xs mx-auto font-medium">
                      Your attendance has been recorded successfully.
                    </p>
                  </div>
                )}
                {results.status === 'flagged' && (
                  <div className="animate-in zoom-in duration-500">
                    <div className="w-28 h-28 bg-orange-50 border border-orange-100 rounded-[2.5rem] flex items-center justify-center mx-auto mb-8 shadow-sm">
                      <Info className="w-14 h-14 text-orange-600" />
                    </div>
                    <h3 className="text-3xl font-bold text-uni-navy mb-4 uppercase tracking-tight">Flagged Verification</h3>
                    <p className="text-uni-text-muted text-sm leading-relaxed max-w-xs mx-auto font-medium">
                      Attendance recorded but proximity data was weak ({results.score}%). A lecturer may need to review your record.
                    </p>
                  </div>
                )}
                {results.error && (
                  <div className="animate-in zoom-in duration-500">
                    <div className="w-28 h-28 bg-red-50 border border-red-100 rounded-[2.5rem] flex items-center justify-center mx-auto mb-8 shadow-sm">
                      <XCircle className="w-14 h-14 text-red-600" />
                    </div>
                    <h3 className="text-3xl font-bold text-uni-navy mb-4 uppercase tracking-tight">Verification Failed</h3>
                    <p className="text-red-600 text-xs leading-relaxed max-w-xs mx-auto font-bold uppercase tracking-wider">{results.error}</p>
                  </div>
                )}
                <button 
                  onClick={() => setResults(null)}
                  className="mt-16 text-uni-navy font-bold text-sm uppercase tracking-widest hover:underline"
                >
                  Return to Dashboard
                </button>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div 
            key="history"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-4"
          >
            {history.length === 0 ? (
              <div className="portal-card p-20 text-center bg-slate-50 border-dashed border-slate-200 rounded-[2rem]">
                <BookOpen className="w-16 h-16 mx-auto mb-6 text-slate-200" />
                <p className="font-bold text-slate-400 uppercase tracking-widest text-sm">No Records Found</p>
                <p className="text-xs text-slate-400 mt-2">Awaiting your first session check-in.</p>
              </div>
            ) : (
              history.map((record) => (
                <div 
                  key={record.id} 
                  className="portal-card p-6 flex items-center justify-between border-l-4 bg-white border-slate-100 hover:shadow-md transition-all group" 
                  style={{ borderLeftColor: record.status === 'approved' ? 'var(--color-uni-success)' : record.status === 'flagged' ? 'var(--color-uni-warning)' : 'var(--color-uni-error)' }}
                >
                  <div className="flex gap-5">
                    <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center border border-slate-100 text-uni-navy">
                      <History className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-uni-navy text-lg tracking-tight">Attendance Session</h4>
                      <div className="flex items-center gap-4 mt-2">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${record.status === 'approved' ? 'bg-green-50 text-green-700 border-green-100' : 'bg-orange-50 text-orange-700 border-orange-100'}`}>
                          {record.status}
                        </span>
                        <span className="text-xs text-uni-text-muted flex items-center gap-1.5 font-bold">
                          <Clock className="w-3.5 h-3.5" />
                          {record.timestamp?.toDate ? record.timestamp.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Pending'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right hidden sm:block">
                     <p className="text-[10px] font-bold text-uni-text-muted uppercase">Confidence</p>
                     <p className="text-2xl font-bold text-uni-navy tracking-tighter">{record.confidenceScore}%</p>
                  </div>
                </div>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

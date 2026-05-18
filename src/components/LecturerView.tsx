import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { saveAs } from 'file-saver';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import { auth, db } from '../lib/firebase';
import { collection, query, where, onSnapshot, addDoc, updateDoc, doc, serverTimestamp, getDocs, deleteDoc } from 'firebase/firestore';
import { Plus, Users, Clock, AlertTriangle, Play, Square, Download, ChevronRight, Loader2, BookOpen, UserCheck, Timer, Share2, FileText, Table as TableIcon, FileDown, Trash2, Search, Filter, ArrowLeft, RefreshCw, Activity, Shield, Network, Database, Terminal, Bluetooth } from 'lucide-react';
import { generateRollingQrPayload } from '../lib/security';
import { motion, AnimatePresence } from 'motion/react';

// Extend jsPDF with autotable types
declare module 'jspdf' {
  interface jsPDF {
    autoTable: (options: any) => jsPDF;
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

export default function LecturerView({ user, forcedTab }: { user: any, forcedTab?: 'dashboard' | 'overview' | 'sessions' | 'history' }) {
  const [view, setView] = useState<'terminal' | 'reports'>('terminal');

  useEffect(() => {
    if (forcedTab) {
      if (forcedTab === 'history') setView('reports');
      else setView('terminal');
    }
  }, [forcedTab]);
  const [courses, setCourses] = useState<any[]>([]);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [timeLeft, setTimeLeft] = useState(15);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCourse, setSelectedCourse] = useState<any>(null);
  const [historyAttendance, setHistoryAttendance] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [bluetoothRequired, setBluetoothRequired] = useState(false);

  useEffect(() => {
    fetchCourses();
  }, []);

  useEffect(() => {
    if (activeSession) {
      const unsub = onSnapshot(
        query(
          collection(db, 'attendance'), 
          where('sessionId', '==', activeSession.id),
          where('lecturerId', '==', user.uid)
        ),
        (snap) => {
          setAttendance(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'attendance')
      );
      return () => unsub();
    }
  }, [activeSession]);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (activeSession && activeSession.status === 'active') {
      timer = setInterval(() => {
        setTimeLeft(prev => {
          if (prev <= 1) {
            updateRollingQr();
            return 15;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [activeSession]);

  const fetchCourses = async () => {
    try {
      const q = query(collection(db, 'courses'), where('lecturerId', '==', user.uid));
      const snap = await getDocs(q);
      setCourses(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'courses');
    } finally {
      setLoading(false);
    }
  };

  const startSession = async (courseId: string) => {
    const { hash, timestamp } = generateRollingQrPayload('temp', user.uid);
    const newSession = {
      courseId,
      lecturerId: user.uid,
      status: 'active',
      startTime: serverTimestamp(),
      currentQrHash: hash,
      qrGenerationTime: timestamp,
      bluetoothRequired
    };
    
    try {
      const docRef = await addDoc(collection(db, 'sessions'), newSession);
      setActiveSession({ id: docRef.id, ...newSession });
      updateRollingQr(docRef.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'sessions');
    }
  };

  const updateRollingQr = async (sid?: string) => {
    const id = sid || activeSession?.id;
    if (!id) return;
    const { hash, timestamp } = generateRollingQrPayload(id, user.uid);
    
    const qrContent = `${id}:${timestamp}:${user.uid}:${hash}`;
    const url = await QRCode.toDataURL(qrContent, { 
      margin: 2, 
      color: { dark: '#1a365d', light: '#ffffff' },
      width: 400
    });
    
    setQrCodeUrl(url);
    try {
      await updateDoc(doc(db, 'sessions', id), {
        currentQrHash: hash,
        qrGenerationTime: timestamp
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `sessions/${id}`);
    }
  };

  const stopSession = async () => {
    if (!activeSession) return;
    try {
      await updateDoc(doc(db, 'sessions', activeSession.id), {
        status: 'closed',
        endTime: serverTimestamp(),
        currentQrHash: null,
        qrGenerationTime: null
      });
      setActiveSession(null);
      setQrCodeUrl('');
      setAttendance([]);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `sessions/${activeSession.id}`);
    }
  };

  const fetchHistoryAttendance = async (courseId: string) => {
    setLoading(true);
    try {
      const q = query(collection(db, 'attendance'), where('courseId', '==', courseId));
      const snap = await getDocs(q);
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setHistoryAttendance(data);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'attendance');
    } finally {
      setLoading(false);
    }
  };

  const exportToExcel = (data: any[], title: string) => {
    const ws = XLSX.utils.json_to_sheet(data.map(r => ({
      'Student ID': r.studentId,
      'Full Name': r.studentName || 'N/A',
      'Matric No': r.matricNo || 'N/A',
      'Session ID': r.sessionId,
      'Timestamp': r.timestamp?.toDate?.().toLocaleString() || new Date(r.timestamp).toLocaleString(),
      'Status': r.status,
      'Confidence': `${r.confidenceScore}%`
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    XLSX.writeFile(wb, `${title}_Attendance.xlsx`);
  };

  const exportToPDF = (data: any[], title: string) => {
    const doc = new jsPDF();
    doc.text(`Attendance Report: ${title}`, 14, 15);
    
    const tableData = data.map(r => [
      r.studentId.slice(-6).toUpperCase(),
      r.studentName || 'N/A',
      r.matricNo || 'N/A',
      r.timestamp?.toDate?.().toLocaleString() || new Date(r.timestamp).toLocaleString(),
      r.status
    ]);

    doc.autoTable({
      startY: 20,
      head: [['ID', 'Name', 'Matric No', 'Date/Time', 'Status']],
      body: tableData,
    });
    doc.save(`${title}_Attendance.pdf`);
  };

  const exportToCSV = (data: any[], title: string) => {
    const csvContent = [
      ['Student ID', 'Full Name', 'Matric No', 'Timestamp', 'Status'].join(','),
      ...data.map(r => [
        r.studentId,
        r.studentName || 'N/A',
        r.matricNo || 'N/A',
        r.timestamp?.toDate?.().toLocaleString() || new Date(r.timestamp).toLocaleString(),
        r.status
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, `${title}_Attendance.csv`);
  };

  const deleteAttendanceEntry = async (id: string, courseId: string) => {
    if (confirm('Delete this attendance record? This cannot be undone.')) {
      try {
        await deleteDoc(doc(db, 'attendance', id));
        fetchHistoryAttendance(courseId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `attendance/${id}`);
      }
    }
  };

  const shareLink = (courseId: string) => {
    const baseUrl = window.location.origin;
    const link = `${baseUrl}?join=${courseId}`;
    if (navigator.share) {
      navigator.share({
        title: 'Join Attendance Session',
        text: `Faculty attendance portal for Course ${courseId}`,
        url: link
      });
    } else {
      navigator.clipboard.writeText(link);
      alert('Attendance link copied to clipboard!');
    }
  };

  const toggleStatus = async (record: any) => {
    const newStatus = record.status === 'approved' ? 'flagged' : 'approved';
    try {
      await updateDoc(doc(db, 'attendance', record.id), { status: newStatus });
      setHistoryAttendance(prev => prev.map(a => a.id === record.id ? { ...a, status: newStatus } : a));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `attendance/${record.id}`);
    }
  };

  const filteredAttendance = historyAttendance.filter(a => 
    a.studentName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    a.matricNo?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    a.studentId?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const activeCourse = activeSession ? courses.find(c => c.id === activeSession.courseId) : null;
  const flaggedCount = attendance.filter(a => a.status === 'flagged').length;

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-10 h-10 animate-spin text-uni-navy" /></div>;

  return (
    <div className="space-y-8">
      {/* View Switcher */}
      <div className="flex bg-slate-100 p-1 rounded-xl w-fit mx-auto shadow-sm border border-slate-200">
        <button 
          onClick={() => setView('terminal')}
          className={`flex items-center gap-2 px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${view === 'terminal' ? 'bg-white text-uni-navy shadow-sm' : 'text-uni-text-muted hover:text-uni-navy'}`}
        >
          <Play className="w-3.5 h-3.5" /> Dashboard
        </button>
        <button 
          onClick={() => setView('reports')}
          className={`flex items-center gap-2 px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${view === 'reports' ? 'bg-white text-uni-navy shadow-sm' : 'text-uni-text-muted hover:text-uni-navy'}`}
        >
          <FileText className="w-3.5 h-3.5" /> Attendance Records
        </button>
      </div>

      <AnimatePresence mode="wait">
        {view === 'terminal' ? (
          <motion.div 
            key="terminal"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
          >
            {/* Session Controls & Stats */}
            <div className="lg:col-span-4 space-y-6">
              <div className="portal-card p-6 bg-white shadow-sm border border-slate-100">
                <div className="flex items-center justify-between mb-6 border-b border-slate-50 pb-4">
                  <div className="flex items-center gap-2">
                     <BookOpen className="w-4 h-4 text-uni-navy" />
                     <h3 className="text-xs font-bold text-uni-navy uppercase tracking-widest">Attendance Sessions</h3>
                  </div>
                  {!activeSession && (
                    <button 
                      onClick={() => setBluetoothRequired(!bluetoothRequired)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-all text-[10px] font-bold uppercase tracking-wider ${bluetoothRequired ? 'bg-uni-accent/10 border-uni-accent/20 text-uni-accent' : 'bg-slate-50 border-slate-200 text-uni-text-muted hover:border-uni-accent/20 hover:text-uni-accent'}`}
                      title="Require Bluetooth Proximity"
                    >
                      <Bluetooth className={`w-3.5 h-3.5 ${bluetoothRequired ? 'animate-pulse' : ''}`} />
                      BLE: {bluetoothRequired ? 'ON' : 'OFF'}
                    </button>
                  )}
                </div>
                
                {activeSession ? (
                  <div className="space-y-4">
                    <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl border-l-4 border-l-uni-navy">
                      <div className="flex justify-between items-start mb-2">
                        <span className="text-[10px] font-bold text-uni-navy uppercase block">Ongoing Session</span>
                        {activeSession.bluetoothRequired && (
                          <div className="flex items-center gap-1 text-[10px] font-bold text-uni-accent">
                            <Bluetooth className="w-3 h-3" />
                            PROXIMITY ACTIVE
                          </div>
                        )}
                      </div>
                      <p className="text-lg font-bold text-uni-navy tracking-tight">
                        {activeCourse?.code}
                      </p>
                      <p className="text-sm font-bold text-uni-navy mt-1">
                        {activeCourse?.title}
                      </p>
                      <p className="text-[10px] text-uni-text-muted font-bold uppercase mt-1">
                        {activeCourse?.department}
                      </p>
                    </div>
                    <button 
                      onClick={stopSession}
                      className="w-full py-4 bg-red-50 text-red-600 border border-red-100 rounded-xl text-xs font-bold uppercase tracking-wider transition-all hover:bg-red-600 hover:text-white shadow-sm"
                    >
                      End Attendance Session
                    </button>
                    <button 
                      onClick={() => shareLink(activeSession.courseId)}
                      className="w-full py-3 bg-slate-100 text-uni-navy rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-slate-200 transition-all border border-slate-200"
                    >
                      <Share2 className="w-3.5 h-3.5" /> Share Attendance Link
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {courses.length === 0 && (
                      <div className="text-center py-8">
                        <p className="text-xs text-uni-text-muted italic">No assigned courses found.</p>
                      </div>
                    )}
                    {courses.map(course => (
                      <button 
                        key={course.id}
                        onClick={() => startSession(course.id)}
                        className="w-full p-4 rounded-xl text-left bg-slate-50 hover:bg-uni-navy hover:text-white border border-slate-100 transition-all group shadow-sm"
                      >
                        <div className="flex justify-between items-center">
                          <div>
                            <p className="text-[10px] font-bold text-uni-accent uppercase tracking-widest leading-none mb-1 group-hover:text-white/80">{course.code}</p>
                            <p className="font-bold text-uni-navy tracking-tight group-hover:text-white transition-colors">{course.title}</p>
                          </div>
                          <div className="w-8 h-8 rounded-lg bg-white/50 flex items-center justify-center group-hover:bg-white/20 transition-all">
                             <Play className="w-3 h-3 text-uni-navy group-hover:text-white" />
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="portal-card p-5 bg-white shadow-sm border border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                     <Users className="w-4 h-4 text-uni-navy" />
                     <span className="w-1.5 h-1.5 rounded-full bg-uni-success shadow-sm"></span>
                  </div>
                  <p className="text-[10px] font-bold text-uni-text-muted uppercase">Signed In</p>
                  <p className="text-3xl font-bold text-uni-navy tracking-tighter">{attendance.length}</p>
                </div>
                <div className="portal-card p-5 bg-white shadow-sm border border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                     <AlertTriangle className={`w-4 h-4 ${flaggedCount > 0 ? 'text-uni-error' : 'text-uni-text-muted opacity-30'}`} />
                  </div>
                  <p className="text-[10px] font-bold text-uni-text-muted uppercase">Flags</p>
                  <p className={`text-3xl font-bold tracking-tighter ${flaggedCount > 0 ? 'text-uni-error' : 'text-slate-200'}`}>{flaggedCount}</p>
                </div>
              </div>
            </div>

            {/* QR & Real-time Info */}
            <div className="lg:col-span-8">
              {activeSession ? (
                <div className="portal-card p-8 items-center flex flex-col bg-white border border-slate-100 shadow-sm relative overflow-hidden">
                  <div className="w-full flex justify-between items-center mb-10 border-b border-slate-50 pb-6">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-3">
                        <div className="w-2.5 h-2.5 rounded-full bg-uni-success animate-pulse shadow-sm" />
                        <span className="text-xs font-bold text-uni-success uppercase tracking-widest">Session QR Active</span>
                      </div>
                      <div className="mt-2">
                        <p className="text-sm font-bold text-uni-navy">{activeCourse?.code} - {activeCourse?.title}</p>
                        <p className="text-[10px] text-uni-text-muted font-bold uppercase">{activeCourse?.department}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 bg-slate-50 px-6 py-2.5 rounded-xl border border-slate-100">
                      <Timer className="w-4 h-4 text-uni-accent" />
                      <span className="text-xl font-bold text-uni-navy tracking-widest">
                        0:{timeLeft.toString().padStart(2, '0')}s
                      </span>
                    </div>
                  </div>

                  <div className="relative group p-4">
                    <div className="bg-white p-6 rounded-3xl shadow-xl border border-slate-100 transition-all duration-700">
                      {qrCodeUrl ? (
                         <img src={qrCodeUrl} alt="Session QR" className="w-[300px] h-[300px] md:w-[460px] md:h-[460px]" />
                      ) : (
                        <div className="w-[300px] h-[300px] md:w-[460px] md:h-[460px] flex items-center justify-center">
                          <Loader2 className="w-12 h-12 animate-spin text-uni-navy" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="w-full max-w-lg mt-12">
                     <div className="flex items-center gap-2 mb-4">
                        <Activity className="w-3.5 h-3.5 text-uni-accent" />
                        <h4 className="text-xs font-bold text-uni-navy uppercase tracking-wider">Attendance Stream</h4>
                     </div>
                     <div className="space-y-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                        {attendance.length === 0 && (
                          <div className="text-center py-12 border-2 border-dashed border-slate-100 rounded-2xl bg-slate-50">
                            <p className="text-xs text-uni-text-muted italic">Awaiting participation...</p>
                          </div>
                        )}
                        {attendance.slice().reverse().map((record) => (
                          <div 
                            key={record.id} 
                            className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 shadow-sm"
                          >
                            <div className="flex items-center gap-3">
                              <div className={`w-1.5 h-1.5 rounded-full ${record.status === 'approved' ? 'bg-uni-success shadow-sm' : 'bg-uni-error'}`} />
                              <div className="flex flex-col">
                                <span className="text-xs font-bold text-uni-navy">
                                  {record.studentName || 'Student'}
                                </span>
                                <span className="text-[10px] text-uni-text-muted font-bold">{record.matricNo || 'N/A'}</span>
                              </div>
                            </div>
                            <div className="text-right flex flex-col items-end">
                               <p className="text-[10px] font-bold text-uni-accent uppercase">{record.confidenceScore}% Valid</p>
                               {record.bluetoothVerified && (
                                 <p className={`text-[9px] font-bold uppercase mt-0.5 ${record.status === 'flagged' && record.signals?.rssi < -80 ? 'text-red-500 animate-pulse' : 'text-uni-success'}`}>
                                   BLE {record.signals?.rssi < -80 ? 'OOB' : 'IN-RANGE'}
                                 </p>
                               )}
                            </div>
                          </div>
                        ))}
                     </div>
                  </div>
                </div>
              ) : (
                <div className="h-full min-h-[600px] portal-card rounded-3xl flex flex-col items-center justify-center border-dashed border-slate-200 text-center p-12 bg-slate-50/30 relative">
                   <div className="p-8 bg-white rounded-[2.5rem] border border-slate-100 shadow-lg mb-10">
                      <Network className="w-14 h-14 text-slate-200" />
                   </div>
                   <h3 className="text-2xl font-bold text-uni-navy mb-4 tracking-tight uppercase">Lecturer Portal Dashboard</h3>
                   <p className="text-uni-text-muted text-sm max-w-sm leading-relaxed mb-8 font-medium">
                      Select a course to manage attendance records or start a new check-in session for your students.
                   </p>
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div 
            key="reports"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            {!selectedCourse ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {courses.map(course => (
                   <button 
                    key={course.id}
                    onClick={() => {
                      setSelectedCourse(course);
                      fetchHistoryAttendance(course.id);
                    }}
                    className="portal-card p-6 bg-white text-left hover:shadow-lg transition-all border border-slate-100 group"
                  >
                    <div className="flex justify-between items-start mb-8">
                      <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center text-uni-navy group-hover:bg-uni-navy group-hover:text-white transition-all duration-300">
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-uni-navy transition-all" />
                    </div>
                    <p className="text-xs font-bold text-uni-accent uppercase tracking-wider mb-1 leading-none">{course.code}</p>
                    <h4 className="text-xl font-bold text-uni-navy tracking-tight mb-2 leading-tight">{course.title}</h4>
                    <p className="text-xs text-uni-text-muted font-bold uppercase">{course.department}</p>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                   <div className="flex items-center gap-4">
                      <button 
                        onClick={() => setSelectedCourse(null)}
                        className="p-2.5 bg-slate-50 border border-slate-100 hover:bg-slate-100 rounded-xl transition-colors text-uni- navy"
                      >
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                      <div>
                         <div className="flex items-center gap-2 mb-1">
                            <span className="text-[10px] font-bold px-2 py-0.5 bg-uni-accent/10 text-uni-accent rounded border border-uni-accent/10 uppercase">{selectedCourse.code}</span>
                            <h3 className="text-2xl font-bold text-uni-navy tracking-tight">{selectedCourse.title}</h3>
                         </div>
                         <p className="text-[10px] text-uni-text-muted font-bold uppercase tracking-wider">Attendance Data Access</p>
                      </div>
                   </div>
                   
                   <div className="flex flex-wrap gap-2">
                      <button 
                        onClick={() => exportToExcel(historyAttendance, selectedCourse.code)}
                        className="flex items-center gap-2 px-4 py-2.5 bg-uni-navy text-white rounded-xl text-xs font-bold border border-uni-navy/10 hover:bg-slate-800 transition-all shadow-sm"
                      >
                        <TableIcon className="w-4 h-4" /> Export Excel
                      </button>
                      <button 
                        onClick={() => exportToPDF(historyAttendance, selectedCourse.code)}
                        className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 text-uni-navy rounded-xl text-xs font-bold border border-slate-200 hover:bg-slate-200 transition-all shadow-sm"
                      >
                        <FileDown className="w-4 h-4" /> Export PDF
                      </button>
                   </div>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                     <div className="relative flex-1 max-w-sm group">
                        <Search className="absolute left-4 top-3.5 w-4 h-4 text-uni-text-muted" />
                        <input 
                          type="text" 
                          placeholder="Search records..." 
                          className="input-portal pl-12"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                        />
                     </div>
                     <button 
                       onClick={() => fetchHistoryAttendance(selectedCourse.id)}
                       className="p-3 bg-white border border-slate-100 rounded-xl hover:bg-slate-50 transition-all shadow-sm"
                       title="Refresh Data"
                     >
                       <RefreshCw className="w-4 h-4 text-uni-navy" />
                     </button>
                  </div>

                  <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-100 text-[11px] font-bold text-uni-text-muted uppercase tracking-widest">
                            <th className="px-8 py-5">Student Name</th>
                            <th className="px-8 py-5">Matric No</th>
                            <th className="px-8 py-5">Time Recorded</th>
                            <th className="px-8 py-5">Status</th>
                            <th className="px-8 py-5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {filteredAttendance.map(record => (
                            <tr key={record.id} className="hover:bg-slate-50/50 transition-all group">
                              <td className="px-8 py-5">
                                <p className="text-sm font-bold text-uni-navy">{record.studentName || 'Student Name'}</p>
                                <p className="text-[10px] text-uni-text-muted font-bold uppercase">ID: {record.studentId.slice(-8).toUpperCase()}</p>
                              </td>
                              <td className="px-8 py-5">
                                <span className="text-[10px] font-bold text-uni-navy bg-slate-100 px-2.5 py-1 rounded border border-slate-200 uppercase">{record.matricNo || 'N/A'}</span>
                              </td>
                              <td className="px-8 py-5">
                                <p className="text-xs text-uni-navy font-bold">{record.timestamp?.toDate?.().toLocaleDateString()}</p>
                                <p className="text-[10px] text-uni-text-muted font-bold">{record.timestamp?.toDate?.().toLocaleTimeString()}</p>
                              </td>
                              <td className="px-8 py-5">
                                <div className="flex flex-col gap-1.5">
                                  <button 
                                    onClick={() => toggleStatus(record)}
                                    className={`text-[10px] font-bold px-3 py-1.5 rounded-lg transition-all uppercase tracking-wider ${record.status === 'approved' ? 'bg-green-50 text-green-700 border border-green-100 hover:bg-green-100' : 'bg-red-50 text-red-700 border border-red-100 hover:bg-red-100'}`}
                                  >
                                    {record.status}
                                  </button>
                                  {record.bluetoothVerified && (
                                    <div className={`flex items-center gap-1.5 text-[9px] font-bold px-2 py-0.5 rounded border uppercase ${record.signals?.rssi < -80 ? 'bg-red-50 text-red-600 border-red-100' : 'bg-green-50 text-green-600 border-green-100'}`}>
                                      <Bluetooth className="w-2.5 h-2.5" />
                                      {record.signals?.rssi < -80 ? 'Proximity Breach' : 'Proximity Valid'}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="px-8 py-5 text-right">
                                <button 
                                  onClick={() => deleteAttendanceEntry(record.id, selectedCourse.id)}
                                  className="p-2.5 text-slate-300 hover:text-red-600 hover:bg-red-50 rounded-xl opacity-0 group-hover:opacity-100 transition-all"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {filteredAttendance.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-20 text-center text-uni-text-muted text-sm italic">
                                No attendance records found.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

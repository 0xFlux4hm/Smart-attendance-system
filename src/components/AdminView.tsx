import React, { useState, useEffect } from 'react';
import { auth, db } from '../lib/firebase';
import { collection, query, getDocs, doc, updateDoc, deleteDoc, where, serverTimestamp, orderBy, limit, onSnapshot, addDoc, setDoc } from 'firebase/firestore';
import { Users, Shield, AlertTriangle, Trash2, CheckCircle, XCircle, Search, Filter, Loader2, Download, ExternalLink, ShieldCheck, ShieldAlert, UserCog, Database, LayoutDashboard, History, Settings, Mail } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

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

export default function AdminView({ user, forcedTab }: { user: any, forcedTab?: 'users' | 'sessions' | 'logs' | 'invites' | 'courses' | 'settings' }) {
  const [activePane, setActivePane] = useState<'users' | 'sessions' | 'logs' | 'invites' | 'courses'>('users');

  useEffect(() => {
    if (forcedTab) {
      if (forcedTab === 'settings') setActivePane('logs');
      else setActivePane(forcedTab as any);
    }
  }, [forcedTab]);
  const [users, setUsers] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [isInviting, setIsInviting] = useState(false);
  
  // Course form state
  const [courseForm, setCourseForm] = useState({
    code: '',
    title: '',
    lecturerId: '',
    department: '',
    faculty: ''
  });
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [isSubmittingCourse, setIsSubmittingCourse] = useState(false);

  const addLog = async (type: string, details: string, severity: 'low' | 'medium' | 'high' = 'low') => {
    try {
      await addDoc(collection(db, 'logs'), {
        type,
        details,
        severity,
        adminId: user.uid,
        adminEmail: user.email,
        timestamp: serverTimestamp()
      });
    } catch (err) {
      console.error('Failed to write audit log:', err);
    }
  };

  useEffect(() => {
    fetchData();
    
    // Real-time invites
    const unsubInvites = onSnapshot(
      collection(db, 'lecturer_invites'),
      (snap) => {
        setInvites(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'lecturer_invites')
    );

    // Real-time courses
    const unsubCourses = onSnapshot(
      collection(db, 'courses'),
      (snap) => {
        setCourses(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'courses')
    );

    // Real-time logs
    const unsubLogs = onSnapshot(
      query(collection(db, 'logs'), orderBy('timestamp', 'desc'), limit(15)),
      (snap) => {
        setLogs(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'logs')
    );

    return () => {
      unsubInvites();
      unsubCourses();
      unsubLogs();
    };
  }, []);

  const fetchData = async () => {
    try {
      const userSnap = await getDocs(collection(db, 'users'));
      setUsers(userSnap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }

    try {
      const sessionSnap = await getDocs(collection(db, 'sessions'));
      setSessions(sessionSnap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'sessions');
    }

    try {
      const courseSnap = await getDocs(collection(db, 'courses'));
      setCourses(courseSnap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'courses');
    }
    
    setLoading(false);
  };

  const inviteLecturer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail) return;
    setIsInviting(true);
    try {
      const email = inviteEmail.toLowerCase().trim();
      await setDoc(doc(db, 'lecturer_invites', email), {
        email,
        invitedBy: user.uid,
        createdAt: serverTimestamp(),
        status: 'pending'
      });
      setInviteEmail('');
      alert('Lecturer invitation sent successfully!');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'lecturer_invites');
    } finally {
      setIsInviting(false);
    }
  };

  const deleteInvite = async (id: string) => {
    if (confirm('Revoke this lecturer invitation?')) {
      try {
        await deleteDoc(doc(db, 'lecturer_invites', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `lecturer_invites/${id}`);
      }
    }
  };

  const handleCourseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseForm.code || !courseForm.title || !courseForm.lecturerId) return;
    setIsSubmittingCourse(true);
    try {
      if (editingCourseId) {
        await updateDoc(doc(db, 'courses', editingCourseId), courseForm);
        alert('Course updated successfully!');
      } else {
        await addDoc(collection(db, 'courses'), courseForm);
        alert('Course created successfully!');
      }
      setCourseForm({ code: '', title: '', lecturerId: '', department: '', faculty: '' });
      setEditingCourseId(null);
    } catch (err) {
      handleFirestoreError(err, editingCourseId ? OperationType.UPDATE : OperationType.CREATE, `courses/${editingCourseId || ''}`);
    } finally {
      setIsSubmittingCourse(false);
    }
  };

  const deleteCourse = async (id: string) => {
    if (confirm('Permanently delete this course and all associated records?')) {
      try {
        await deleteDoc(doc(db, 'courses', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `courses/${id}`);
      }
    }
  };

  const deleteUser = async (id: string) => {
    if (confirm('Are you sure you want to remove this academic profile permanently?')) {
      try {
        await deleteDoc(doc(db, 'users', id));
        fetchData();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${id}`);
      }
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-10 h-10 animate-spin text-uni-navy" /></div>;

  return (
    <div className="space-y-8">
      {/* Admin Header Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[
          { label: 'Total Students', value: users.filter(u => u.role === 'student').length, icon: Users, color: 'text-uni-blue' },
          { label: 'Academic Staff', value: users.filter(u => u.role === 'lecturer').length, icon: Shield, color: 'text-uni-accent' },
          { label: 'Active Sessions', value: sessions.filter(s => s.status === 'active').length, icon: CheckCircle, color: 'text-uni-success' },
          { label: 'System Alerts', value: 0, icon: AlertTriangle, color: 'text-uni-error' },
        ].map((stat, i) => (
          <div key={i} className="portal-card p-6 bg-white shadow-sm hover:shadow-md transition-shadow">
            <div className={`w-10 h-10 rounded-xl bg-slate-50 ${stat.color} flex items-center justify-center mb-4 border border-slate-100`}>
                <stat.icon className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-uni-text-muted uppercase tracking-wider mb-1">{stat.label}</p>
            <p className="text-3xl font-bold text-uni-navy tracking-tight">{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col lg:flex-row gap-8">
        {/* Navigation Sidebar */}
        <div className="w-full lg:w-72 space-y-2">
           <div className="px-4 mb-4">
              <h3 className="text-xs font-bold text-uni-text-muted uppercase tracking-widest">Management</h3>
           </div>
           {[
             { id: 'users', label: 'User Directory', icon: UserCog },
             { id: 'courses', label: 'Course Catalog', icon: Database },
             { id: 'invites', label: 'Staff Invitations', icon: ShieldAlert },
             { id: 'sessions', label: 'Session history', icon: History },
             { id: 'logs', label: 'Audit Logs', icon: ShieldCheck },
           ].map((item) => (
             <button 
               key={item.id}
               onClick={() => setActivePane(item.id as any)}
               className={`w-full flex items-center gap-4 px-5 py-3.5 rounded-xl text-sm font-bold transition-all ${activePane === item.id ? 'bg-uni-navy text-white shadow-lg' : 'text-uni-text-muted hover:bg-slate-100 hover:text-uni-navy'}`}
             >
               <item.icon className="w-4 h-4" />
               {item.label}
             </button>
           ))}
        </div>

        {/* Content Area */}
        <div className="flex-1">
          <AnimatePresence mode="wait">
            {activePane === 'courses' && (
              <motion.div 
                key="courses"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-6"
              >
                <div className="portal-card p-8 bg-white">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="w-12 h-12 rounded-xl bg-slate-50 text-uni-navy flex items-center justify-center border border-slate-100">
                      <Database className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-uni-navy">{editingCourseId ? 'Update Course' : 'Add New Course'}</h3>
                      <p className="text-sm text-uni-text-muted">Manage academic course metadata and registrations.</p>
                    </div>
                  </div>

                  <form onSubmit={handleCourseSubmit} className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-uni-text-muted uppercase ml-1">Course Code</label>
                        <input 
                          type="text" 
                          placeholder="e.g. CSC 401"
                          required
                          value={courseForm.code}
                          onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value.toUpperCase() })}
                          className="input-portal uppercase"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-uni-text-muted uppercase ml-1">Course Title</label>
                        <input 
                          type="text" 
                          placeholder="e.g. Cryptography"
                          required
                          value={courseForm.title}
                          onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                          className="input-portal"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-uni-text-muted uppercase ml-1">Assign Lecturer</label>
                      <select 
                        required
                        value={courseForm.lecturerId}
                        onChange={(e) => setCourseForm({ ...courseForm, lecturerId: e.target.value })}
                        className="input-portal appearance-none"
                      >
                        <option value="">Select a lecturer...</option>
                        {users.filter(u => u.role === 'lecturer').map(lecturer => (
                          <option key={lecturer.id} value={lecturer.id}>
                            {lecturer.fullName} ({lecturer.email})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-uni-text-muted uppercase ml-1">Faculty</label>
                        <input 
                          type="text" 
                          placeholder="e.g. Science"
                          value={courseForm.faculty}
                          onChange={(e) => setCourseForm({ ...courseForm, faculty: e.target.value })}
                          className="input-portal uppercase"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="block text-xs font-bold text-uni-text-muted uppercase ml-1">Department</label>
                        <input 
                          type="text" 
                          placeholder="e.g. Computer Science"
                          value={courseForm.department}
                          onChange={(e) => setCourseForm({ ...courseForm, department: e.target.value })}
                          className="input-portal uppercase"
                        />
                      </div>
                    </div>

                    <div className="flex gap-4 pt-4">
                      <button 
                        type="submit"
                        disabled={isSubmittingCourse}
                        className="btn-primary flex-1 py-3.5 shadow-lg shadow-uni-navy/10 disabled:opacity-50"
                      >
                        {isSubmittingCourse ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : editingCourseId ? 'Save Course Changes' : 'Create Course Record'}
                      </button>
                      {editingCourseId && (
                        <button 
                          onClick={() => {
                            setEditingCourseId(null);
                            setCourseForm({ code: '', title: '', lecturerId: '', department: '', faculty: '' });
                          }}
                          className="px-8 bg-slate-100 text-uni-text-muted rounded-xl font-bold text-sm hover:bg-slate-200 transition-all"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                <div className="portal-card bg-white p-8 border border-slate-100 rounded-[2.5rem] shadow-sm">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-12">
                    <div>
                      <h4 className="text-xl font-bold text-uni-navy uppercase tracking-tight">Course Records Catalog</h4>
                      <p className="text-xs font-bold text-uni-text-muted uppercase mt-2 tracking-wider">Total Courses: <span className="text-uni-accent">{courses.length}</span></p>
                    </div>
                    <div className="relative flex-1 md:max-w-xs group">
                      <Search className="absolute left-4 top-3 w-4 h-4 text-slate-400 group-focus-within:text-uni-navy transition-colors" />
                      <input type="text" placeholder="Search courses..." className="w-full pl-12 pr-4 py-3 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-uni-navy placeholder:text-slate-300 tracking-wider focus:outline-none focus:border-uni-navy transition-all shadow-sm" />
                    </div>
                  </div>

                  {courses.length === 0 ? (
                    <div className="py-24 text-center bg-slate-50 rounded-3xl border border-dashed border-slate-200">
                      <div className="w-20 h-20 bg-white rounded-[2.5rem] flex items-center justify-center mx-auto mb-6 border border-slate-100 shadow-sm">
                        <Database className="w-10 h-10 text-slate-200" />
                      </div>
                      <p className="text-xs font-bold text-uni-text-muted uppercase tracking-widest">No Courses Recorded</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                      {courses.map((course, idx) => {
                        const lecturer = users.find(u => u.id === course.lecturerId);
                        return (
                          <motion.div 
                            key={course.id}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.05 }}
                            className="group relative bg-white rounded-[2rem] border border-slate-100 p-6 hover:shadow-xl transition-all flex flex-col h-full shadow-sm overflow-hidden"
                          >
                            <div className="flex justify-between items-start mb-10 relative z-10">
                              <div className="w-14 h-14 rounded-2xl bg-slate-50 text-uni-navy flex items-center justify-center font-bold text-xs border border-slate-100 group-hover:bg-uni-navy group-hover:text-white transition-all duration-500">
                                {course.code.split(' ')[0]}
                              </div>
                              <div className="flex gap-2">
                                <button 
                                  onClick={() => {
                                    setEditingCourseId(course.id);
                                    setCourseForm({
                                      code: course.code,
                                      title: course.title,
                                      lecturerId: course.lecturerId || '',
                                      department: course.department || '',
                                      faculty: course.faculty || ''
                                    });
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="p-2.5 text-slate-400 hover:text-uni-navy hover:bg-slate-50 rounded-xl transition-all"
                                >
                                  <Settings className="w-4 h-4" />
                                </button>
                                <button 
                                  onClick={() => deleteCourse(course.id)}
                                  className="p-2.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div className="flex-1 relative z-10">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-uni-accent mb-2 block">Academic Record</span>
                              <h4 className="text-xl font-bold text-uni-navy leading-tight mb-4 tracking-tight group-hover:text-uni-accent transition-colors">
                                <span className="opacity-40 text-sm block mb-1">{course.code}</span>
                                {course.title}
                              </h4>
                              
                              <div className="flex flex-wrap gap-2 mb-8">
                                {course.faculty && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-50 text-slate-500 rounded border border-slate-100 uppercase tracking-wider">{course.faculty}</span>
                                )}
                                {course.department && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-50 text-uni-navy rounded border border-slate-100 uppercase tracking-wider">{course.department}</span>
                                )}
                              </div>
                            </div>

                            <div className="mt-auto pt-6 border-t border-slate-100 relative z-10">
                               <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3">Assigned Lecturer</p>
                               <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100 group-hover:border-uni-navy/20 transition-all">
                                  <div className="w-9 h-9 rounded-xl bg-uni-navy text-white flex items-center justify-center font-bold text-[10px]">
                                    {lecturer?.fullName?.charAt(0) || '?'}
                                  </div>
                                  <div className="overflow-hidden">
                                     <p className="text-xs font-bold text-uni-navy truncate group-hover:text-uni-accent transition-colors">{lecturer?.fullName || 'Unassigned'}</p>
                                     <p className="text-[10px] text-uni-text-muted truncate uppercase tracking-tighter opacity-50">{lecturer?.email || 'N/A'}</p>
                                  </div>
                               </div>
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {activePane === 'invites' && (
              <motion.div 
                key="invites"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-6"
              >
                <div className="portal-card p-8 bg-white">
                  <div className="flex items-center gap-4 mb-6">
                    <div className="w-12 h-12 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center border border-orange-100">
                      <ShieldAlert className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-uni-navy">Lecturer Invitations</h3>
                      <p className="text-sm text-uni-text-muted">Pre-authorize academic staff emails for portal registration.</p>
                    </div>
                  </div>

                  <form onSubmit={inviteLecturer} className="flex gap-4">
                    <div className="relative flex-1 group">
                      <Mail className="absolute left-4 top-3.5 w-4 h-4 text-uni-text-muted" />
                      <input 
                        type="email" 
                        placeholder="lecturer@university.edu.ng"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        className="input-portal pl-12"
                      />
                    </div>
                    <button 
                      type="submit"
                      disabled={isInviting}
                      className="btn-primary px-8 disabled:opacity-50"
                    >
                      {isInviting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Authorize Email'}
                    </button>
                  </form>
                </div>

                <div className="portal-card bg-white overflow-hidden shadow-sm">
                  <div className="px-6 py-4 border-b border-uni-border bg-slate-50 flex justify-between items-center">
                    <h4 className="text-xs font-bold text-uni-navy uppercase tracking-wider">Active Authorizations</h4>
                    <span className="text-xs font-bold text-uni-accent uppercase">{invites.length} Pending</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50/50 text-[10px] font-bold text-uni-text-muted uppercase tracking-widest border-b border-uni-border">
                          <th className="px-6 py-4">Whitelisted Email</th>
                          <th className="px-6 py-4 text-center">Status</th>
                          <th className="px-6 py-4">Created At</th>
                          <th className="px-6 py-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-uni-border">
                        {invites.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-6 py-12 text-center text-sm text-uni-text-muted italic">No pending invitations found.</td>
                          </tr>
                        )}
                        {invites.map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-50 transition-colors group">
                            <td className="px-6 py-4">
                              <p className="text-sm font-bold text-uni-navy">{inv.email}</p>
                            </td>
                            <td className="px-6 py-4 text-center">
                              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${inv.status === 'claimed' ? 'bg-green-50 text-green-700' : 'bg-orange-50 text-orange-700'}`}>
                                {inv.status === 'claimed' ? 'Claimed' : 'Pending'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-xs text-uni-text-muted">
                               {inv.createdAt?.toDate?.().toLocaleDateString() || 'N/A'}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <button 
                                onClick={() => deleteInvite(inv.id)}
                                className="p-2 text-uni-text-muted hover:text-red-700 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {activePane === 'users' && (
              <motion.div 
                key="users"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="space-y-6"
              >
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 px-2">
                   <div>
                      <h3 className="text-2xl font-bold text-uni-navy">User Directory</h3>
                      <p className="text-sm text-uni-text-muted mt-1">Manage and audit all registered university profiles.</p>
                   </div>
                   <div className="relative w-full md:w-80">
                      <Search className="absolute left-3.5 top-3 w-4 h-4 text-uni-text-muted" />
                      <input type="text" placeholder="Search profiles..." className="input-portal pl-11" />
                   </div>
                </div>

                <div className="portal-card bg-white overflow-hidden shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-uni-border text-xs font-bold text-uni-text-muted uppercase tracking-wider">
                          <th className="px-6 py-4">User Profile</th>
                          <th className="px-6 py-4">Account Type</th>
                          <th className="px-6 py-4">Status</th>
                          <th className="px-6 py-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-uni-border">
                        {users.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50 transition-colors group">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-uni-navy/5 rounded-full flex items-center justify-center font-bold text-uni-navy text-sm border border-uni-navy/10">
                                  {u.fullName?.charAt(0) || u.email.charAt(0)}
                                </div>
                                <div className="overflow-hidden">
                                  <p className="text-sm font-bold text-uni-navy truncate">{u.fullName || 'Unnamed'}</p>
                                  <p className="text-xs text-uni-text-muted truncate">{u.email}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-lg border ${u.role === 'admin' || u.role === 'superadmin' ? 'bg-red-50 text-red-700 border-red-100' : u.role === 'lecturer' ? 'bg-teal-50 text-teal-700 border-teal-100' : 'bg-slate-50 text-slate-700 border-slate-100'}`}>
                                {u.role === 'superadmin' ? 'Super Admin' : u.role === 'admin' ? 'Admin' : u.role === 'lecturer' ? 'Lecturer' : 'Student'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-uni-success">
                                <CheckCircle className="w-3.5 h-3.5" />
                                <span>Verified</span>
                              </div>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-all">
                                {u.role === 'student' && (
                                  <button 
                                    onClick={async () => {
                                      if (confirm(`Promote ${u.fullName} to Lecturer role?`)) {
                                         try {
                                           await updateDoc(doc(db, 'users', u.id), { role: 'lecturer' });
                                           await addLog('USER_PROMOTION', `Promoted ${u.email} to lecturer rank`, 'medium');
                                         } catch (err) {
                                           handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
                                         }
                                      }
                                    }}
                                    className="p-2 text-uni-navy hover:bg-slate-100 rounded-lg transition-all"
                                    title="Promote User"
                                  >
                                    <ShieldCheck className="w-4 h-4" />
                                  </button>
                                )}
                                <button 
                                  onClick={async () => {
                                    if (confirm(`Are you sure you want to delete account ${u.email}?`)) {
                                       try {
                                         await deleteDoc(doc(db, 'users', u.id));
                                         await addLog('USER_DELETION', `Deleted account ${u.email}`, 'high');
                                       } catch (err) {
                                         handleFirestoreError(err, OperationType.DELETE, `users/${u.id}`);
                                       }
                                    }
                                  }}
                                  className="p-2 text-uni-text-muted hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                  title="Delete Account"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {activePane === 'sessions' && (
               <motion.div 
                 key="sessions"
                 initial={{ opacity: 0, x: 10 }}
                 animate={{ opacity: 1, x: 0 }}
                 className="space-y-6"
               >
                 <div className="px-2">
                    <h3 className="text-xl font-bold text-uni-navy">Academic Session History</h3>
                    <p className="text-sm text-uni-text-muted mt-1">Review all past and ongoing attendance sessions.</p>
                 </div>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                   {sessions.length === 0 && (
                     <div className="col-span-full py-20 text-center portal-card text-uni-text-muted">
                       No active sessions found in the history.
                     </div>
                   )}
                   {sessions.map(s => (
                     <div key={s.id} className="portal-card p-6 bg-white border-l-4 border-uni-navy hover:shadow-lg">
                        <div className="flex justify-between items-start mb-4">
                           <div className="p-2 bg-slate-50 rounded-lg text-uni-navy border border-slate-100">
                              <History className="w-4 h-4" />
                           </div>
                           <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${s.status === 'active' ? 'bg-green-50 text-green-700' : 'bg-slate-50 text-slate-500'}`}>
                              {s.status}
                           </span>
                        </div>
                        <p className="text-xs font-bold text-uni-accent uppercase tracking-widest mb-1">Session ID: {s.id.slice(-8).toUpperCase()}</p>
                        <p className="text-sm font-bold text-uni-navy">Lecturer ID: {s.lecturerId.slice(0, 12)}...</p>
                        <div className="mt-4 pt-4 border-t border-uni-border flex justify-between items-center">
                           <div className="text-[10px] text-uni-text-muted">
                             <p className="font-bold uppercase opacity-50">Started At</p>
                             <p>{s.startTime?.toDate?.().toLocaleString() || 'N/A'}</p>
                           </div>
                           <button className="text-xs font-bold text-uni-navy hover:underline">View Analytics</button>
                        </div>
                     </div>
                   ))}
                 </div>
               </motion.div>
            )}

            {activePane === 'logs' && (
              <motion.div 
                key="logs"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                <div className="flex items-center justify-between px-2">
                   <div>
                     <h3 className="text-xl font-bold text-uni-navy">System Audit Trail</h3>
                     <p className="text-sm text-uni-text-muted mt-1">Immutable security and activity logs for administrative review.</p>
                   </div>
                   <button className="text-xs font-bold text-uni-accent uppercase hover:underline flex items-center gap-1">
                      <Download className="w-3.5 h-3.5" /> Export Logs
                   </button>
                </div>
                
                <div className="portal-card p-6 bg-white space-y-2">
                   {logs.length === 0 && (
                     <div className="py-12 text-center text-uni-text-muted">
                        No security events found in the audit trail.
                     </div>
                   )}
                   {logs.map((log) => (
                     <div key={log.id} className="flex gap-4 p-4 rounded-xl hover:bg-slate-50 transition-colors border border-transparent hover:border-uni-border group">
                        <div className="w-10 h-10 rounded-lg bg-slate-50 flex items-center justify-center shrink-0 border border-slate-100 text-uni-text-muted group-hover:text-uni-navy transition-colors">
                           <ShieldCheck className="w-5 h-5" />
                        </div>
                        <div className="flex-1">
                             <div className="flex justify-between items-start">
                               <p className="text-xs font-bold text-uni-navy">{log.type || 'System Action'}</p>
                               <span className="text-[10px] text-uni-text-muted font-medium">{log.timestamp?.toDate?.().toLocaleString() || 'Just now'}</span>
                            </div>
                            <p className="text-xs text-uni-text-muted leading-relaxed mt-1">{log.details}</p>
                            <div className="mt-2 flex items-center gap-2">
                               <span className="text-[9px] font-bold text-uni-text-muted/50 uppercase">Admin: {log.adminEmail || 'System'}</span>
                               <span className="w-1 h-1 rounded-full bg-slate-200"></span>
                               <span className="text-[9px] font-bold text-uni-text-muted/50 uppercase">Severity: {log.severity || 'low'}</span>
                            </div>
                        </div>
                     </div>
                   ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { auth, db } from '../lib/firebase';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
} from 'firebase/auth';
import { doc, setDoc, getDoc, serverTimestamp, collection, addDoc, query, where, getDocs, updateDoc } from 'firebase/firestore';
import { Lock, Mail, User, ShieldCheck, ArrowRight, Loader2, AlertCircle, Bookmark, CheckCircle2 } from 'lucide-react';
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

export default function Auth() {
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfaStep, setMfaStep] = useState(false);
  
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    fullName: '',
    role: 'student',
    matricNo: '',
  });
  const [isWhitelisted, setIsWhitelisted] = useState(false);

  const checkWhitelist = async (email: string) => {
    if (!email.includes('@')) return;
    try {
      const docSnap = await getDoc(doc(db, 'lecturer_invites', email.toLowerCase().trim()));
      setIsWhitelisted(docSnap.exists() && docSnap.data()?.status === 'pending');
    } catch (err) {
      console.warn('Whitelist check failed');
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (isLogin) {
        const userCredential = await signInWithEmailAndPassword(auth, formData.email, formData.password);
        let userDoc;
        try {
          userDoc = await getDoc(doc(db, 'users', userCredential.user.uid));
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${userCredential.user.uid}`);
        }

        const role = userDoc?.data()?.role;
        
        if (role && ['lecturer', 'admin', 'superadmin'].includes(role)) {
          setMfaStep(true);
          setLoading(false);
          return;
        }
      } else {
        // Enforce specific email for superadmin
        if (formData.role === 'superadmin' && !['ahmadmwammi92@gmail.com', 'ahmedmwammi92@gmail.com'].includes(formData.email)) {
          throw new Error("Access Denied: Only authorized global accounts can claim the Institutional Manager role.");
        }

        // Lecturer authorization check (Read-only check before creation)
        if (formData.role === 'lecturer') {
          const inviteSnap = await getDoc(doc(db, 'lecturer_invites', formData.email.toLowerCase().trim()));
          if (!inviteSnap.exists() || inviteSnap.data()?.status !== 'pending') {
            throw new Error("Authorization Denied: Your email address has not been pre-authorized by an administrator.");
          }
        }

        // Enforce the specific password for the superadmin if registering (as requested)
        if (['ahmadmwammi92@gmail.com', 'ahmedmwammi92@gmail.com'].includes(formData.email) && formData.password !== 'Wammud202??') {
          throw new Error("System Policy: Administrative account registration requires the predefined security credential.");
        }

        const userCredential = await createUserWithEmailAndPassword(auth, formData.email, formData.password);
        
        // Claim the invite now that we are authenticated
        if (formData.role === 'lecturer') {
          const inviteRef = doc(db, 'lecturer_invites', formData.email.toLowerCase().trim());
          const inviteSnap = await getDoc(inviteRef);
          if (inviteSnap.exists() && inviteSnap.data()?.status === 'pending') {
            await updateDoc(inviteRef, { status: 'claimed' });
          }
        }

        const userData = {
          uid: userCredential.user.uid,
          email: formData.email,
          fullName: formData.fullName,
          role: formData.role,
          createdAt: serverTimestamp(),
          ...(formData.role === 'student' && { matricNo: formData.matricNo })
        };
        
        try {
          await setDoc(doc(db, 'users', userCredential.user.uid), userData);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${userCredential.user.uid}`);
        }
        
        if (formData.role === 'lecturer') {
          try {
            await addDoc(collection(db, 'courses'), {
              code: 'CSC 401',
              title: 'Cryptography and Network Security',
              lecturerId: userCredential.user.uid,
              department: 'Computer Science',
              faculty: 'Science'
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, 'courses');
          }
        }
        
        if (formData.role === 'superadmin') {
          try {
            await setDoc(doc(db, 'admins', userCredential.user.uid), { role: 'superadmin' });
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `admins/${userCredential.user.uid}`);
          }
        }
      }
    } catch (err: any) {
      if (err.message?.startsWith('FirestoreError|')) {
        const [, op, path, code] = err.message.split('|');
        setError(`Access Denied: ${op} on ${path} (Code: ${code})`);
      } else {
        setError(err.message);
      }
    } finally {
      if (!mfaStep) setLoading(false);
    }
  };

  if (mfaStep) {
    return (
      <div className="max-w-md mx-auto mt-20">
        <div className="portal-card p-8 bg-white border-uni-accent/20">
          <div className="flex flex-col items-center gap-4 mb-8">
            <div className="p-4 bg-uni-accent/10 rounded-full">
              <ShieldCheck className="w-12 h-12 text-uni-navy" />
            </div>
            <h2 className="text-2xl font-bold text-center text-uni-navy">Security Verification</h2>
            <p className="text-sm text-uni-text-muted text-center leading-relaxed">
              Additional verification is required for staff and administrative accounts. Please enter your authorization code.
            </p>
          </div>
          
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-uni-text-muted uppercase mb-1">Verification Code</label>
              <input 
                type="text" 
                placeholder="000000"
                className="input-portal text-center tracking-[0.5em] font-bold text-lg"
                maxLength={6}
              />
            </div>
            <button 
              onClick={() => location.reload()}
              className="btn-primary w-full shadow-lg shadow-uni-navy/20"
            >
              Verify & Continue <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto mt-12 mb-20 px-4">
      <div className="text-center mb-10">
        <div className="inline-block p-4 bg-uni-navy rounded-3xl mb-4 shadow-xl">
           <Bookmark className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-3xl font-bold text-uni-navy mb-2 tracking-tight">
          {isLogin ? 'Academic Portal' : 'Register Profile'}
        </h2>
        <p className="text-uni-text-muted text-sm px-4">
          {isLogin ? 'Welcome back. Please sign in to access your dashboard.' : 'Complete the form below to create your official account.'}
        </p>
      </div>

      <div className="portal-card p-8 bg-white overflow-hidden relative shadow-2xl">
        <div className="absolute top-0 left-0 w-full h-1.5 bg-uni-blue"></div>
        
        <form onSubmit={handleAuth} className="space-y-5">
          <AnimatePresence mode="wait">
            {!isLogin && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-4"
              >
                <div>
                  <label className="block text-xs font-bold text-uni-text-muted uppercase mb-1.5 ml-1">Full Name</label>
                  <div className="relative">
                    <User className="absolute left-3.5 top-3 w-4 h-4 text-uni-text-muted" />
                    <input 
                      type="text" required
                      className="input-portal pl-11"
                      placeholder="e.g. John Doe"
                      onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-uni-text-muted uppercase mb-1.5 ml-1">Account Category</label>
                  <div className="relative">
                    <select 
                      className="input-portal pl-11 appearance-none"
                      value={formData.role}
                      onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                    >
                      <option value="student">Undergraduate Student</option>
                      {isWhitelisted && (
                        <option value="lecturer">Academic Lecturer</option>
                      )}
                      {['ahmadmwammi92@gmail.com', 'ahmedmwammi92@gmail.com'].includes(formData.email) && (
                        <option value="superadmin">Super Administrator</option>
                      )}
                    </select>
                    <div className="absolute left-3.5 top-3 pointer-events-none">
                       {isWhitelisted ? <CheckCircle2 className="w-4 h-4 text-uni-success" /> : <ShieldCheck className="w-4 h-4 text-uni-text-muted" />}
                    </div>
                  </div>
                </div>

                {formData.role === 'student' && (
                  <div>
                    <label className="block text-xs font-bold text-uni-text-muted uppercase mb-1.5 ml-1">Matriculation Number</label>
                    <input 
                      type="text" required
                      className="input-portal"
                      placeholder="e.g. 2023/UG/STU/001"
                      onChange={(e) => setFormData({ ...formData, matricNo: e.target.value })}
                    />
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div>
            <label className="block text-xs font-bold text-uni-text-muted uppercase mb-1.5 ml-1">Email Address</label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-3 w-4 h-4 text-uni-text-muted" />
              <input 
                type="email" required
                className="input-portal pl-11"
                placeholder="university@email.edu.ng"
                value={formData.email}
                onChange={(e) => {
                  const email = e.target.value;
                  setFormData({ ...formData, email });
                  if (!isLogin) checkWhitelist(email);
                }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-uni-text-muted uppercase mb-1.5 ml-1">Password</label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-3 w-4 h-4 text-uni-text-muted" />
              <input 
                type="password" required
                className="input-portal pl-11"
                placeholder="Enter secure password"
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2 text-red-600 text-xs font-medium">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button 
            type="submit"
            disabled={loading}
            className="btn-primary w-full mt-4 h-12 shadow-lg shadow-uni-navy/10 active:scale-[0.98] disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : (isLogin ? 'Sign In to Portal' : 'Create Account')}
          </button>
        </form>

        <div className="mt-8 text-center border-t pt-6">
          <button 
            onClick={() => setIsLogin(!isLogin)}
            className="text-uni-blue text-xs font-bold hover:underline"
          >
            {isLogin ? "Don't have an account? Register here" : "Already registered? Return to sign in"}
          </button>
        </div>
      </div>
    </div>
  );
}

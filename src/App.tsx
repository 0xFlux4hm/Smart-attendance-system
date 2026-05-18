import React, { useState, useEffect } from 'react';
import { auth, db } from './lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, collection, setDoc, getDocs, query, where } from 'firebase/firestore';
import Layout from './components/Layout';
import Auth from './components/Auth';
import StudentView from './components/StudentView';
import LecturerView from './components/LecturerView';
import AdminView from './components/AdminView';
import { Loader2, GraduationCap } from 'lucide-react';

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
  // Throw a simple string to avoid circularity issues if JSON.stringify fails or if something higher up stringifies
  throw new Error(`FirestoreError|${operationType}|${path}|${errorCode}`);
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [initializing, setInitializing] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setLoading(true);
      if (fbUser) {
        // Fetch user metadata from firestore
        try {
          const docRef = doc(db, 'users', fbUser.uid);
          const docSnap = await getDoc(docRef);
          
          if (docSnap.exists()) {
            let userData = docSnap.data();
            
            // Auto-promote special admin accounts if they are not already superadmin
            if (['ahmadmwammi92@gmail.com', 'ahmedmwammi92@gmail.com'].includes(fbUser.email || '') && userData.role !== 'superadmin') {
              try {
                await setDoc(doc(db, 'users', fbUser.uid), { role: 'superadmin' }, { merge: true });
                userData.role = 'superadmin';
                console.log("System Security: Administrative role auto-provisioned.");
              } catch (e) {
                console.error("System Security: Failed to auto-provision administrative role.", e);
              }
            }

            setUser({ 
              uid: fbUser.uid, 
              email: fbUser.email, 
              emailVerified: fbUser.emailVerified,
              ...userData 
            });
          } else {
            setUser({ uid: fbUser.uid, email: fbUser.email, emailVerified: fbUser.emailVerified });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
          setUser(fbUser);
        }
        // Seed initial data if needed (one-time logic for demo)
        await seedData();
      } else {
        setUser(null);
      }
      setLoading(false);
      setInitializing(false);
    });

    return () => unsub();
  }, []);

  const seedData = async () => {
    try {
      // Check if courses exist, if not create some for demo
      // We don't use handleFirestoreError here to avoid crashing the init flow
      const courseSnap = await getDocs(collection(db, 'courses'));
      if (courseSnap.empty) {
        console.log("System Initialization: Course catalog is empty.");
      }
    } catch (err) {
      console.warn("System Initialization: Could not verify course catalog (Permission Denied or Network).");
    }
  };

  if (initializing) {
    return (
      <div className="min-h-screen bg-uni-bg flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center animate-pulse">
          <div className="w-20 h-20 bg-uni-navy rounded-3xl flex items-center justify-center shadow-2xl mb-8">
            <GraduationCap className="w-10 h-10 text-white" />
          </div>
          <h2 className="text-xl font-bold text-uni-navy tracking-tight mb-2">UniAttend Portal</h2>
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-uni-accent" />
            <span className="text-xs font-bold text-uni-text-muted uppercase tracking-wider">Loading Portal...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Layout user={user} activeTab={activeTab} setActiveTab={setActiveTab}>
      {!user ? (
        <Auth />
      ) : (
        <div className="space-y-8 animate-in fade-in duration-700">
          <header className="mb-10">
            <h2 className="text-3xl font-extrabold text-uni-navy tracking-tight mb-2">
              {activeTab === 'dashboard' ? (user.role === 'student' ? 'Student Dashboard' : user.role === 'lecturer' ? 'Administrative Portal' : 'Systems Management') : 
               activeTab.charAt(0) === 's' && activeTab !== 'students' ? 'Account Preferences' :
               activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}
            </h2>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-uni-accent"></span>
              <p className="text-uni-text-muted text-[11px] font-bold uppercase tracking-widest">
                Authenticated Gateway: Secure Session Active
              </p>
            </div>
          </header>

          {user.role === 'student' && <StudentView user={user} forcedTab={activeTab === 'history' ? 'history' : 'scan'} />}
          {user.role === 'lecturer' && <LecturerView user={user} forcedTab={activeTab === 'history' ? 'history' : activeTab === 'courses' ? 'overview' : 'overview'} />}
          {(user.role === 'admin' || user.role === 'superadmin') && <AdminView user={user} forcedTab={activeTab === 'courses' ? 'courses' : activeTab === 'students' ? 'users' : activeTab === 'history' ? 'sessions' : activeTab === 'settings' ? 'logs' : 'users'} />}
        </div>
      )}
    </Layout>
  );
}

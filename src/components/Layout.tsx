import React from 'react';
import { GraduationCap, LogOut, Shield, Bell, Network, Grid, Clock, Activity, Settings, User } from 'lucide-react';
import { auth } from '../lib/firebase';
import { motion } from 'motion/react';

interface LayoutProps {
  children: React.ReactNode;
  user: any;
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export default function Layout({ children, user, activeTab, setActiveTab }: LayoutProps) {
  const handleLogout = () => auth.signOut();

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: Grid, roles: ['student', 'lecturer', 'admin', 'superadmin'] },
    { id: 'courses', label: 'Courses', icon: Network, roles: ['lecturer', 'admin', 'superadmin'] },
    { id: 'students', label: 'Students', icon: User, roles: ['admin', 'superadmin'] },
    { id: 'history', label: 'History', icon: Clock, roles: ['student', 'lecturer', 'admin', 'superadmin'] },
  ];

  const bottomItems = [
    { id: 'settings', label: 'Settings', icon: Settings, roles: ['student', 'lecturer', 'admin', 'superadmin'] },
  ];

  const filteredNavItems = navItems.filter(item => !item.roles || item.roles.includes(user?.role));
  const filteredBottomItems = bottomItems.filter(item => !item.roles || item.roles.includes(user?.role));

  return (
    <div className="min-h-screen bg-uni-bg text-uni-text-dark font-sans flex overflow-hidden">
      {/* Side Navigation */}
      <aside className="w-20 lg:w-64 bg-slate-900 flex flex-col z-50 shrink-0">
        <div className="p-6 flex items-center gap-3">
          <div className="w-10 h-10 bg-uni-accent/20 rounded-xl flex items-center justify-center border border-uni-accent/20">
            <GraduationCap className="w-6 h-6 text-white" />
          </div>
          <div className="hidden lg:block">
            <h1 className="font-bold text-xl text-white leading-tight tracking-tight">
              UniAttend
            </h1>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider -mt-1">
              Attendance System
            </p>
          </div>
        </div>

        <nav className="flex-1 px-4 space-y-2 mt-4">
           {filteredNavItems.map(item => (
             <SidebarItem 
               key={item.id} 
               icon={item.icon} 
               label={item.label} 
               active={activeTab === item.id} 
               onClick={() => setActiveTab(item.id)}
             />
           ))}
           
           <div className="pt-4 mt-4 border-t border-slate-800">
             {filteredBottomItems.map(item => (
               <SidebarItem 
                 key={item.id} 
                 icon={item.icon} 
                 label={item.label} 
                 active={activeTab === item.id} 
                 onClick={() => setActiveTab(item.id)}
               />
             ))}
           </div>
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="flex items-center gap-3 px-2">
            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-white font-bold">
               {user?.fullName?.charAt(0) || user?.email?.charAt(0)}
            </div>
            <div className="hidden lg:block overflow-hidden">
               <p className="text-xs font-bold text-white truncate">{user?.fullName || 'Academic Staff'}</p>
               <p className="text-[10px] text-slate-400 font-bold uppercase truncate">{user?.role}</p>
            </div>
          </div>
          <button 
            onClick={handleLogout}
            className="w-full mt-4 flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:bg-red-500/10 hover:text-red-400 transition-all group"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden lg:block uppercase tracking-widest">Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-8 sticky top-0 z-40">
           <div className="flex items-center gap-6">
              <div className="flex flex-col">
                 <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Environment</p>
                 <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-500"></div>
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Production Stable</span>
                 </div>
              </div>
           </div>

           <div className="flex items-center gap-4">
              <div className="px-3 py-1 bg-uni-accent/5 rounded-lg border border-uni-accent/10 flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-uni-accent" />
                <span className="text-[10px] font-mono font-bold text-uni-accent">
                  {new Date().toLocaleTimeString()}
                </span>
              </div>
              <button className="p-2 text-uni-text-muted hover:text-white transition-colors relative">
                 <Bell className="w-5 h-5" />
                 <span className="absolute top-2 right-2 w-1.5 h-1.5 bg-red-500 rounded-full"></span>
              </button>
           </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto bg-uni-bg custom-scrollbar p-8">
           <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.3 }}
              className="max-w-7xl mx-auto"
           >
              {children}
           </motion.div>
        </main>
      </div>
    </div>
  );
}

interface SidebarItemProps {
  icon: any;
  label: string;
  active?: boolean;
  onClick?: () => void;
  key?: string | number;
}

function SidebarItem({ icon: Icon, label, active = false, onClick }: SidebarItemProps) {
  return (
    <button 
      onClick={onClick}
      className={`w-full flex items-center gap-4 px-4 py-3 rounded-xl transition-all group ${active ? 'bg-uni-accent text-white shadow-md' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}
    >
      <Icon className={`w-5 h-5 ${active ? 'text-white' : 'group-hover:text-uni-accent'}`} />
      <span className="hidden lg:block text-xs font-bold uppercase tracking-wider truncate">{label}</span>
      {active && (
        <div className="hidden lg:block ml-auto w-1.5 h-1.5 rounded-full bg-white/30"></div>
      )}
    </button>
  );
}

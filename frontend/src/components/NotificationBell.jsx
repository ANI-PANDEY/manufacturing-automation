import React, { useState, useEffect, useRef } from 'react';
import { Bell, CheckCheck, ShieldAlert, CreditCard, Users, Boxes, Info } from 'lucide-react';
import { orgService } from '../services/api';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';

const NotificationBell = ({ onNavigateTab }) => {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filterTab, setFilterTab] = useState('all');
  const popRef = useRef(null);

  const fetchNotifications = async () => {
    try {
      const res = await orgService.getNotifications();
      if (res.data?.success) {
        setNotifications(res.data.notifications || []);
        setUnreadCount(res.data.unreadCount || 0);
      }
    } catch (_) {}
  };

  useEffect(() => {
    fetchNotifications();
    const timer = setInterval(fetchNotifications, 20000);

    let channel = null;
    if (isSupabaseConfigured && supabase) {
      channel = supabase
        .channel('sahajo-notifications-bell')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => {
          fetchNotifications();
        })
        .subscribe();
    }

    return () => {
      clearInterval(timer);
      if (channel && supabase) supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (popRef.current && !popRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMarkRead = async (notif) => {
    try {
      if (!notif.is_read) {
        await orgService.markNotificationRead(notif._id || notif.id);
        setNotifications((prev) =>
          prev.map((n) => ((n._id || n.id) === (notif._id || notif.id) ? { ...n, is_read: true } : n))
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      }
      setOpen(false);
      if (notif.action_url && onNavigateTab) {
        if (notif.action_url.includes('billing')) onNavigateTab('billing');
        else if (notif.action_url.includes('team')) onNavigateTab('team');
        else if (notif.action_url.includes('audit')) onNavigateTab('audit-logs');
        else if (notif.action_url.includes('notifications')) onNavigateTab('notifications');
      }
    } catch (_) {}
  };

  const handleMarkAll = async () => {
    try {
      await orgService.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (_) {}
  };

  const filtered = notifications.filter((n) => {
    if (filterTab === 'all') return true;
    return n.category === filterTab;
  });

  const renderIcon = (cat) => {
    if (cat === 'billing') return <CreditCard className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
    if (cat === 'team') return <Users className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
    if (cat === 'approval') return <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
    if (cat === 'inventory') return <Boxes className="w-3.5 h-3.5 text-purple-500 shrink-0" />;
    return <Info className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
  };

  return (
    <div className="relative shrink-0" ref={popRef}>
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="relative h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition cursor-pointer"
        title="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center animate-pulse shadow">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden animate-fadeIn">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
            <span className="text-xs font-black text-slate-900 dark:text-white">
              Notifications ({unreadCount} unread)
            </span>
            <button
              type="button"
              onClick={handleMarkAll}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          </div>

          <div className="flex gap-1 px-3 py-2 border-b border-slate-100 dark:border-slate-800 overflow-x-auto no-scrollbar">
            {[
              { id: 'all', label: 'All' },
              { id: 'billing', label: 'Billing' },
              { id: 'team', label: 'Team' },
              { id: 'approval', label: 'Approvals' },
              { id: 'inventory', label: 'Alerts' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap cursor-pointer ${
                  filterTab === t.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">No notifications in this category.</p>
            ) : (
              filtered.slice(0, 10).map((n) => (
                <button
                  key={n._id || n.id}
                  type="button"
                  onClick={() => handleMarkRead(n)}
                  className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex items-start gap-2.5 cursor-pointer ${
                    !n.is_read ? 'bg-indigo-50/50 dark:bg-indigo-950/20' : ''
                  }`}
                >
                  <div className="mt-0.5">{renderIcon(n.category)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{n.title}</p>
                      {!n.is_read && <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                      {n.message}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNavigateTab && onNavigateTab('notifications');
              }}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              View All Notifications & Approvals
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;

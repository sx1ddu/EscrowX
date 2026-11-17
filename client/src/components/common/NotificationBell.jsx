import { useState, useRef, useEffect } from 'react';
import { Bell } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { markAllRead } from '../../store/slices/ui.slice.js';

const NotificationBell = () => {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef(null);
  const dispatch = useDispatch();
  const notifications = useSelector((state) => state.ui.notifications) || [];
  const unread = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleToggle = () => {
    setOpen((prev) => !prev);
    if (!open && unread > 0) {
      dispatch(markAllRead());
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={handleToggle}
        className={`p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition relative ${
          open ? 'bg-slate-100 text-slate-900' : ''
        }`}
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-trust-600 ring-2 ring-white" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-ledger-lg z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
          <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
                Notifications
              </span>
              {unread > 0 && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-trust-100 text-trust-700">
                  {unread} new
                </span>
              )}
            </div>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => dispatch(markAllRead())}
                className="text-[11px] text-trust-600 hover:text-trust-800 font-medium"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
            {notifications.length === 0 ? (
              <div className="py-8 text-center px-4">
                <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                <p className="text-xs text-slate-500">No notifications recorded yet.</p>
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-3.5 text-xs transition hover:bg-slate-50 ${
                    !n.read ? 'bg-trust-50/40' : ''
                  }`}
                >
                  <p className="text-slate-800 font-medium leading-snug">{n.message}</p>
                  <span className="text-[10px] text-slate-400 font-mono mt-1 block">
                    {n.type?.toUpperCase()} · Just now
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;

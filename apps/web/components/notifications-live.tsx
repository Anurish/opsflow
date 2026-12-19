'use client';

import Link from 'next/link';
import { Bell } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import { api } from './data';
import { workspacePath } from './routes';

const Live = createContext({ unread: 0, revision: 0, connected: false, refresh: () => {} });

export function NotificationsProvider({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const [unread, setUnread] = useState(0);
  const [revision, setRevision] = useState(0);
  const [connected, setConnected] = useState(false);
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    const socket = io({ path: '/api/realtime', addTrailingSlash: false, auth: { organizationId }, transports: ['websocket', 'polling'], reconnectionDelayMax: 5000, tryAllTransports: true });
    const onConnect = () => { setConnected(true); refresh(); };
    const onDisconnect = (reason: string) => {
      setConnected(false);
      if (reason === 'io server disconnect') socket.connect();
    };
    socket.on('connect', onConnect).on('disconnect', onDisconnect).on('notifications:changed', refresh);
    window.addEventListener('focus', refresh);
    const timer = setInterval(() => { if (!socket.connected) refresh(); }, 30000);
    return () => {
      socket.off().disconnect();
      window.removeEventListener('focus', refresh);
      clearInterval(timer);
    };
  }, [organizationId]);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ unread: number }>('/organizations/' + organizationId + '/procurement/notifications/unread', 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setUnread(result.unread); }).catch(() => {});
    return () => controller.abort();
  }, [organizationId, revision]);
  return <Live.Provider value={{ unread, revision, connected, refresh }}>{children}</Live.Provider>;
}

export const useNotifications = () => useContext(Live);

export function NotificationBell() {
  const { unread } = useNotifications();
  return <Link href={workspacePath('notifications')} className="button button-ghost icon-button notification-bell"
    aria-label={unread ? 'Open notifications, ' + unread + ' unread' : 'Open notifications'}><Bell size={18} />
    {unread > 0 && <span aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}</Link>;
}

import { useEffect, useRef, useState } from 'react';
import { getStoredToken } from '../services/api';

export interface WsEventMessage {
  type: string;
  payload?: unknown;
  timestamp?: string;
}

export function useWebSocketRoom(
  room: string | null,
  onEvent: (msg: WsEventMessage) => void,
  authKey?: string | null,
  wsToken?: string | null,
) {
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const wsDisabled =
      typeof import.meta !== 'undefined' &&
      (import.meta as { env?: Record<string, string | undefined> }).env
        ?.VITE_DISABLE_WS === 'true';
    if (!room || wsDisabled || typeof WebSocket === 'undefined') {
      setConnected(false);
      return;
    }

    let active = true;
    let ws: WebSocket | null = null;
    let retryTimer: number | undefined;
    let failCount = 0;
    let everReady = false;

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = wsToken || getStoredToken();
      const url = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(room)}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        // The TCP/WebSocket handshake is not sufficient: the server only
        // considers the client connected after room authorization succeeds.
        if (token && ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as WsEventMessage;
          if (parsed.type === 'connection:ready') {
            everReady = true;
            failCount = 0;
            if (active) setConnected(true);
          }
          callbackRef.current(parsed);
        } catch {
          // Ignore malformed ws messages
        }
      };

      ws.onclose = (event) => {
        if (!active) return;
        setConnected(false);

        // The server uses 1008 for missing/invalid credentials or a room
        // authorization failure. Retrying the same credentials cannot help;
        // let the existing HTTP polling fallback continue until auth changes.
        if (event.code === 1008) return;

        failCount += 1;
        // If WebSocket upgrades are unavailable, pages already fall back to
        // HTTP polling so stop retrying after 2 failed handshakes.
        if (!everReady && failCount >= 2) {
          return;
        }
        const delay = Math.min(30000, 3000 * failCount);
        retryTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      active = false;
      setConnected(false);
      if (retryTimer) window.clearTimeout(retryTimer);
      if (ws) ws.close();
    };
  }, [room, authKey, wsToken]);

  return { connected };
}

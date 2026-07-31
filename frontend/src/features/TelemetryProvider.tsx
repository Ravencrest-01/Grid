import React, { useEffect, useRef } from 'react';
import { useTelemetryStore } from '@/store/telemetry';
import { WsClient } from '@/lib/ws';
import { getSubstations } from '@/lib/api';
import { ConnectionStatus } from '@/components/created/grid/ConnectionStatus';

export function TelemetryProvider({ children }: { children: React.ReactNode }) {
  const processMessage = useTelemetryStore((state) => state.processMessage);
  const setWsStatus = useTelemetryStore((state) => state.setWsStatus);
  const wsStatus = useTelemetryStore((state) => state.wsStatus);
  
  const clientRef = useRef<WsClient | null>(null);

  useEffect(() => {
    // The hub serves /ws/telemetry, not /ws — and the scheme has to follow the
    // page's, or a deployed HTTPS build gets blocked as mixed content.
    const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl =
      import.meta.env.VITE_WS_URL || `${scheme}//${window.location.host}/ws/telemetry`;
    
    const client = new WsClient(wsUrl, processMessage, setWsStatus);
    clientRef.current = client;
    client.connect();

    // The hub routes by substation and sends nothing until asked, so an
    // un-subscribed socket looks healthy while delivering no frames at all.
    // The dashboard shows the whole grid, so subscribe to every substation.
    const controller = new AbortController();
    getSubstations(controller.signal)
      .then((subs) => client.subscribe(subs.map((s) => s.id)))
      .catch(() => {
        /* the socket stays open; the next reconnect retries the handshake */
      });

    return () => {
      controller.abort();
      client.disconnect();
    };
  }, [processMessage, setWsStatus]);

  return (
    <>
      <div style={{ position: 'fixed', top: 'var(--gs-space-4)', right: 'var(--gs-space-4)', zIndex: 50 }}>
        <ConnectionStatus status={wsStatus} />
      </div>
      {children}
    </>
  );
}

'use client';

// ============================================================
// FIELDMATE BETA 1 — Live Site TV Player
// Hybrid component: consumes 206 Partial Content NAS stream,
// listens to WebSockets for live video rotation updates.
// ============================================================

import React, { useEffect, useRef, useState } from 'react';
import { useOnLiveTvUpdate } from '@/context/WebSocketProvider';
import { getToken } from '@/lib/auth';

interface LiveTVPlayerProps {
  ownerId: string;
  projectId: string;
  initialVideoName: string | null;
  projectName: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4100/api/v1';

export default function LiveTVPlayer({
  ownerId,
  projectId,
  initialVideoName,
  projectName,
}: LiveTVPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentVideo, setCurrentVideo] = useState<string | null>(initialVideoName);
  const [error, setError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  // ── Construct Stream URL ────────────────────────────────────
  // We attach the JWT as a query param because <video src> cannot send auth headers easily
  // NOTE: In production, consider using presigned short-lived URLs or service workers.
  const getStreamUrl = (fileName: string) => {
    const token = getToken();
    // Security: Encoding the file name to prevent path traversal in the URL
    const safeName = encodeURIComponent(fileName);
    return `${API_BASE}/storage/stream/${ownerId}/${projectId}/${safeName}?token=${token}`;
  };

  // ── WebSocket Subscription ──────────────────────────────────
  useOnLiveTvUpdate((payload) => {
    // If the update is for this project, switch the video source automatically
    if (payload.projectId === projectId && payload.fileName) {
      console.log(`[LiveTV] Received new video for ${projectName}: ${payload.fileName}`);
      setCurrentVideo(payload.fileName);
      setError(null);
      // Auto-play the new video
      if (videoRef.current) {
        videoRef.current.load();
        videoRef.current.play().catch((err) => {
          console.error('[LiveTV] Auto-play failed:', err);
        });
      }
    }
  });

  // ── Video Error Handling ────────────────────────────────────
  const handleVideoError = () => {
    const err = videoRef.current?.error;
    if (err) {
      console.error('[LiveTV] Playback error:', err);
      // Determine if it's a network/NAS issue
      if (err.code === err.MEDIA_ERR_NETWORK) {
        setError('Network error: NAS storage might be busy.');
      } else if (err.code === err.MEDIA_ERR_SRC_NOT_SUPPORTED) {
        setError('Video format not supported or file not found on NAS.');
      } else {
        setError('An error occurred during playback.');
      }
    }
    setIsPlaying(false);
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h3 style={styles.title}>🔴 Live Site TV: {projectName}</h3>
        {currentVideo && <span style={styles.badge}>Live</span>}
      </div>

      <div style={styles.playerWrapper}>
        {error ? (
          <div style={styles.errorOverlay}>
            <p>⚠️ {error}</p>
            <button onClick={() => setError(null)} style={styles.retryBtn}>
              Retry
            </button>
          </div>
        ) : !currentVideo ? (
          <div style={styles.emptyState}>
            <p>No active feed for this site.</p>
          </div>
        ) : (
          <video
            ref={videoRef}
            src={getStreamUrl(currentVideo)}
            controls
            autoPlay
            muted // Muted to allow auto-play in modern browsers
            playsInline
            onError={handleVideoError}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            style={styles.video}
          >
            Your browser does not support the video tag.
          </video>
        )}
      </div>

      <div style={styles.footer}>
        <small>Current feed: {currentVideo || 'None'}</small>
        <small>{isPlaying ? '▶ Playing' : '⏸ Paused'}</small>
      </div>
    </div>
  );
}

// ── Minimal inline styles (To be replaced by design system later) ──
const styles: Record<string, React.CSSProperties> = {
  container: {
    border: '1px solid #333',
    borderRadius: '8px',
    backgroundColor: '#111',
    color: '#fff',
    overflow: 'hidden',
    fontFamily: 'sans-serif',
  },
  header: {
    padding: '12px 16px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid #333',
  },
  title: { margin: 0, fontSize: '1rem', fontWeight: 600 },
  badge: {
    backgroundColor: '#e53e3e',
    color: '#fff',
    padding: '2px 8px',
    borderRadius: '4px',
    fontSize: '0.75rem',
    fontWeight: 'bold',
    animation: 'pulse 2s infinite',
  },
  playerWrapper: {
    position: 'relative',
    width: '100%',
    aspectRatio: '16/9',
    backgroundColor: '#000',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  video: { width: '100%', height: '100%', objectFit: 'contain' },
  errorOverlay: { textAlign: 'center', color: '#ff8a8a' },
  retryBtn: {
    marginTop: '8px',
    padding: '6px 12px',
    backgroundColor: '#333',
    color: '#fff',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
  },
  emptyState: { color: '#888' },
  footer: {
    padding: '8px 16px',
    display: 'flex',
    justifyContent: 'space-between',
    backgroundColor: '#1a1a1a',
    color: '#aaa',
    fontSize: '0.8rem',
  },
};

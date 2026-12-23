import { useEffect, useRef, useState } from 'react'
import { WS_BASE_URL } from '../api'
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  ScoreSnapshot,
} from '../types'

export type SocketStatus = 'connecting' | 'live' | 'reconnecting' | 'offline'

interface UseMatchSocketCallbacks {
  onBall: (ball: BallEvent) => void
  onCommentary: (seq: number, aiCommentary: string) => void
  onScoreUpdate: (payload: {
    cycle: number
    currentInnings: 1 | 2
    score: ScoreSnapshot
    status: 'upcoming' | 'live' | 'completed'
    resultText: string | null
  }) => void
  onChat: (message: ChatMessage) => void
  onLeaderboard: (leaderboard: LeaderboardEntry[]) => void
  onInningsSummary: (summary: InningsSummary) => void
}

export const useMatchSocket = (
  matchId: string,
  initialSince: number | null,
  callbacks: UseMatchSocketCallbacks,
) => {
  const [status, setStatus] = useState<SocketStatus>('connecting')
  const lastSeqRef = useRef<number>(0)
  const callbacksRef = useRef(callbacks)

  useEffect(() => {
    callbacksRef.current = callbacks
  }, [callbacks])

  useEffect(() => {
    if (initialSince === null) return

    lastSeqRef.current = Math.max(lastSeqRef.current, initialSince)

    let disposed = false
    let ws: WebSocket | null = null
    let reconnectTimer: number | null = null
    let retryAttempt = 0

    const connect = () => {
      if (disposed) return

      setStatus(retryAttempt === 0 ? 'connecting' : 'reconnecting')
      const url = `${WS_BASE_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`
      ws = new WebSocket(url)

      ws.onopen = () => {
        retryAttempt = 0
      }

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as Record<string, unknown>
          const type = data.type

          if (type === 'connected') {
            if (typeof data.lastSeq === 'number') {
              lastSeqRef.current = Math.max(lastSeqRef.current, data.lastSeq)
            }
            setStatus('live')
            return
          }

          if (type === 'ball') {
            const ball = data as unknown as BallEvent
            if (ball.seq <= lastSeqRef.current) return
            lastSeqRef.current = ball.seq
            callbacksRef.current.onBall(ball)
            return
          }

          if (
            type === 'commentary' &&
            typeof data.seq === 'number' &&
            typeof data.aiCommentary === 'string'
          ) {
            callbacksRef.current.onCommentary(data.seq, data.aiCommentary)
            return
          }

          if (type === 'score_update') {
            callbacksRef.current.onScoreUpdate({
              cycle: data.cycle as number,
              currentInnings: data.currentInnings as 1 | 2,
              score: data.score as ScoreSnapshot,
              status: data.status as 'upcoming' | 'live' | 'completed',
              resultText: (data.resultText as string | null) ?? null,
            })
            return
          }

          if (type === 'chat' && data.message) {
            callbacksRef.current.onChat(data.message as ChatMessage)
            return
          }

          if (type === 'leaderboard' && Array.isArray(data.leaderboard)) {
            callbacksRef.current.onLeaderboard(
              data.leaderboard as LeaderboardEntry[],
            )
            return
          }

          if (type === 'innings_summary' && data.summary) {
            callbacksRef.current.onInningsSummary(
              data.summary as InningsSummary,
            )
          }
        } catch {
          // Ignore malformed WS frame
        }
      }

      ws.onclose = () => {
        if (disposed) return
        setStatus('reconnecting')
        const delay = Math.min(1000 * 2 ** retryAttempt, 10_000)
        retryAttempt += 1
        reconnectTimer = window.setTimeout(connect, delay)
      }

      ws.onerror = () => {
        if (!disposed) {
          ws?.close()
        }
      }
    }

    const handleOnline = () => {
      if (!disposed && (!ws || ws.readyState === WebSocket.CLOSED)) {
        if (reconnectTimer) window.clearTimeout(reconnectTimer)
        retryAttempt = 0
        connect()
      }
    }

    const handleOffline = () => {
      if (!disposed) setStatus('offline')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    connect()

    return () => {
      disposed = true
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      ws?.close()
    }
  }, [matchId, initialSince])

  return { status, lastSeqRef }
}

import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './api'
import { AskMatchPanel } from './components/AskMatchPanel'
import { AuthModal } from './components/AuthModal'
import { BallFeed } from './components/BallFeed'
import { FanChatPanel } from './components/FanChatPanel'
import { GameProgressChart } from './components/GameProgressChart'
import { PredictionsPanel } from './components/PredictionsPanel'
import { Scoreboard } from './components/Scoreboard'
import { useMatchSocket } from './hooks/useMatchSocket'
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  Match,
  Prediction,
  User,
} from './types'

const MATCH_ID = 'demo'
const TOKEN_KEY = 'krikbuzz_token'
const ALERTS_KEY = 'krikbuzz_wicket_alerts'
const CACHE_KEY = 'krikbuzz_cached_match'

type AlertSoundKind = 'wicket' | 'six' | 'four' | 'win'

const playMatchChime = (kind: AlertSoundKind) => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return

    const ctx = new AudioCtx()
    const now = ctx.currentTime

    const notes =
      kind === 'win'
        ? [
            // ~10-second celebratory stadium fanfare
            { freq: 523.25, start: 0.0, dur: 0.25, type: 'triangle' as OscillatorType },
            { freq: 659.25, start: 0.24, dur: 0.25, type: 'triangle' as OscillatorType },
            { freq: 783.99, start: 0.48, dur: 0.25, type: 'triangle' as OscillatorType },
            { freq: 1046.5, start: 0.72, dur: 0.55, type: 'triangle' as OscillatorType },
            { freq: 783.99, start: 1.35, dur: 0.22, type: 'triangle' as OscillatorType },
            { freq: 1046.5, start: 1.6, dur: 0.65, type: 'triangle' as OscillatorType },
            { freq: 587.33, start: 2.35, dur: 0.24, type: 'triangle' as OscillatorType },
            { freq: 698.46, start: 2.6, dur: 0.24, type: 'triangle' as OscillatorType },
            { freq: 880.0, start: 2.85, dur: 0.3, type: 'triangle' as OscillatorType },
            { freq: 1174.66, start: 3.16, dur: 0.6, type: 'triangle' as OscillatorType },
            { freq: 659.25, start: 3.85, dur: 0.25, type: 'triangle' as OscillatorType },
            { freq: 783.99, start: 4.1, dur: 0.25, type: 'triangle' as OscillatorType },
            { freq: 987.77, start: 4.35, dur: 0.3, type: 'triangle' as OscillatorType },
            { freq: 1046.5, start: 4.66, dur: 0.75, type: 'triangle' as OscillatorType },
            { freq: 523.25, start: 5.5, dur: 0.3, type: 'sawtooth' as OscillatorType },
            { freq: 659.25, start: 5.8, dur: 0.3, type: 'sawtooth' as OscillatorType },
            { freq: 783.99, start: 6.1, dur: 0.3, type: 'sawtooth' as OscillatorType },
            { freq: 1046.5, start: 6.4, dur: 0.8, type: 'triangle' as OscillatorType },
            { freq: 1318.51, start: 7.25, dur: 0.7, type: 'triangle' as OscillatorType },
            { freq: 1046.5, start: 8.0, dur: 0.45, type: 'triangle' as OscillatorType },
            { freq: 1318.51, start: 8.48, dur: 0.45, type: 'triangle' as OscillatorType },
            { freq: 1567.98, start: 8.95, dur: 1.05, type: 'triangle' as OscillatorType },
          ]
        : kind === 'wicket'
          ? [
              { freq: 440, start: 0, dur: 0.16, type: 'sawtooth' as OscillatorType },
              { freq: 349.23, start: 0.15, dur: 0.18, type: 'sawtooth' as OscillatorType },
              { freq: 261.63, start: 0.31, dur: 0.28, type: 'triangle' as OscillatorType },
            ]
          : kind === 'six'
            ? [
                { freq: 523.25, start: 0, dur: 0.12, type: 'triangle' as OscillatorType },
                { freq: 659.25, start: 0.11, dur: 0.12, type: 'triangle' as OscillatorType },
                { freq: 783.99, start: 0.22, dur: 0.14, type: 'triangle' as OscillatorType },
                { freq: 1046.5, start: 0.34, dur: 0.26, type: 'triangle' as OscillatorType },
              ]
            : [
                { freq: 659.25, start: 0, dur: 0.12, type: 'triangle' as OscillatorType },
                { freq: 880, start: 0.12, dur: 0.2, type: 'triangle' as OscillatorType },
              ]

    for (const note of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = note.type
      osc.frequency.setValueAtTime(note.freq, now + note.start)
      gain.gain.setValueAtTime(0.001, now + note.start)
      gain.gain.exponentialRampToValueAtTime(
        kind === 'wicket' ? 0.16 : kind === 'win' ? 0.15 : 0.2,
        now + note.start + 0.02,
      )
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + note.start)
      osc.stop(now + note.start + note.dur + 0.02)
    }

    const cleanupMs = kind === 'win' ? 10_500 : 900
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined)
    }, cleanupMs)
  } catch {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}

type SectionTab = 'feed' | 'scorecard' | 'predict' | 'chat' | 'ask'

const NAV_ITEMS: ReadonlyArray<{
  key: SectionTab
  label: string
  shortLabel: string
  icon: string
}> = [
  { key: 'feed', label: 'Live Match', shortLabel: 'Live', icon: '⚡' },
  { key: 'scorecard', label: 'Scorecard & Chart', shortLabel: 'Stats', icon: '📊' },
  { key: 'predict', label: 'Predictions', shortLabel: 'Predict', icon: '🎯' },
  { key: 'chat', label: 'Fan Chat', shortLabel: 'Chat', icon: '💬' },
  { key: 'ask', label: 'Ask the Match AI', shortLabel: 'Ask AI', icon: '✨' },
]

export default function App() {
  const [match, setMatch] = useState<Match | null>(null)
  const [balls, setBalls] = useState<BallEvent[]>([])
  const [initialSince, setInitialSince] = useState<number | null>(null)
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_KEY),
  )
  const [user, setUser] = useState<User | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [simulating, setSimulating] = useState(false)
  const [activeTab, setActiveTab] = useState<SectionTab>('feed')
  const [usingCachedSnapshot, setUsingCachedSnapshot] = useState(false)
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false
    return (
      localStorage.getItem(ALERTS_KEY) === 'true' &&
      Notification.permission === 'granted'
    )
  })
  const [alertNotice, setAlertNotice] = useState<string | null>(null)
  const [clockText, setClockText] = useState<string>(() =>
    new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }),
  )

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
          timeZone: 'Asia/Kolkata',
        }),
      )
    }, 30_000)
    return () => window.clearInterval(id)
  }, [])

  // Restore user session if a token is saved
  useEffect(() => {
    if (!token) {
      return
    }

    let cancelled = false
    api
      .me(token)
      .then((res) => {
        if (!cancelled) setUser(res.user)
      })
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_KEY)
          setToken(null)
          setUser(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [token])

  // Load initial match state, recent balls, leaderboard, and chat
  const fetchInitialData = useCallback(async () => {
    const [matchRes, lbRes, chatRes] = await Promise.all([
      api.getMatch(MATCH_ID),
      api.getLeaderboard(MATCH_ID),
      api.getChat(MATCH_ID, 50),
    ])

    const startSeq = Math.max(0, matchRes.match.lastSeq - 48)
    const ballsRes = await api.getBalls(MATCH_ID, startSeq, 60)
    const orderedDesc = [...ballsRes.balls].sort((a, b) => b.seq - a.seq)
    const latestSeq =
      orderedDesc.length > 0 ? orderedDesc[0].seq : matchRes.match.lastSeq

    return {
      match: matchRes.match,
      leaderboard: lbRes.leaderboard,
      messages: chatRes.messages,
      balls: orderedDesc,
      latestSeq,
    }
  }, [])

  // Persist latest match snapshot for offline scorecard viewing
  useEffect(() => {
    if (!match) return
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ match, balls: balls.slice(0, 30), savedAt: Date.now() }),
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [match, balls])

  const loadInitialData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await fetchInitialData()
      setMatch(data.match)
      setLeaderboard(data.leaderboard)
      setChatMessages(data.messages)
      setBalls(data.balls)
      setInitialSince(data.latestSeq)
      setUsingCachedSnapshot(false)
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Could not connect to Krikbuzz Live backend. Make sure the server is running.',
      )
    } finally {
      setLoading(false)
    }
  }, [fetchInitialData])

  useEffect(() => {
    let cancelled = false
    fetchInitialData()
      .then((data) => {
        if (cancelled) return
        setMatch(data.match)
        setLeaderboard(data.leaderboard)
        setChatMessages(data.messages)
        setBalls(data.balls)
        setInitialSince(data.latestSeq)
        setLoadError(null)
        setUsingCachedSnapshot(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        // Fall back to cached scorecard snapshot when offline / backend unreachable
        try {
          const raw = localStorage.getItem(CACHE_KEY)
          if (raw) {
            const cached = JSON.parse(raw) as { match?: Match; balls?: BallEvent[] }
            if (cached.match) {
              setMatch(cached.match)
              if (Array.isArray(cached.balls)) setBalls(cached.balls)
              setUsingCachedSnapshot(true)
              return
            }
          }
        } catch {
          // Ignore invalid cache
        }
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Could not connect to Krikbuzz Live backend. Make sure the server is running.',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [fetchInitialData])

  // Load authenticated user's prediction history
  useEffect(() => {
    if (!token || !user) {
      return
    }

    let cancelled = false
    api
      .getMyPredictions(MATCH_ID, token)
      .then((res) => {
        if (!cancelled) setPredictions(res.predictions)
      })
      .catch(() => {
        if (!cancelled) setPredictions([])
      })

    return () => {
      cancelled = true
    }
  }, [token, user])

  // Real-time WebSocket hub with ordered replay on reconnect
  const { status: wsStatus } = useMatchSocket(MATCH_ID, initialSince, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev
        return [ball, ...prev].slice(0, 120)
      })
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              lastSeq: Math.max(prev.lastSeq, ball.seq),
            }
          : prev,
      )
      // Trigger distinct sound chime + browser notification on wickets, 6s, and 4s
      if (wicketAlertsEnabled && (ball.isWicket || ball.runsBat === 6 || ball.runsBat === 4)) {
        const kind: AlertSoundKind = ball.isWicket
          ? 'wicket'
          : ball.runsBat === 6
            ? 'six'
            : 'four'
        playMatchChime(kind)

        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            const title = ball.isWicket
              ? 'WICKET! — Krikbuzz Live AI'
              : ball.runsBat === 6
                ? 'SIX! — Krikbuzz Live AI'
                : 'FOUR! — Krikbuzz Live AI'
            const body = ball.isWicket
              ? `${ball.dismissedPlayer ?? ball.batter} out (${ball.wicketType?.replace('_', ' ') ?? 'wicket'}) · ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets} (${ball.scoreAfter.overs} ov)`
              : `${ball.batter} hits ${ball.runsBat === 6 ? 'a massive SIX' : 'a crisp FOUR'} off ${ball.bowler}! · ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets} (${ball.scoreAfter.overs} ov)`

            new Notification(title, {
              body,
              icon: '/favicon.svg',
              tag: `${kind}-${ball.seq}`,
            })
          } catch {
            // Ignore notification errors in restricted contexts
          }
        }
      }

      if (ball.isWicket || (ball.isLegal && ball.legalBallsAfter % 6 === 0)) {
        void api
          .getMatch(MATCH_ID)
          .then((res) => setMatch(res.match))
          .catch(() => undefined)
        if (token && ball.isLegal && ball.legalBallsAfter % 6 === 0) {
          void api
            .getMyPredictions(MATCH_ID, token)
            .then((res) => setPredictions(res.predictions))
            .catch(() => undefined)
        }
      }
    },
    onCommentary: (seq, aiCommentary) => {
      setBalls((prev) =>
        prev.map((b) => (b.seq === seq ? { ...b, aiCommentary } : b)),
      )
    },
    onScoreUpdate: (payload) => {
      setMatch((prev) => {
        if (
          prev &&
          prev.status !== 'completed' &&
          payload.status === 'completed' &&
          wicketAlertsEnabled
        ) {
          playMatchChime('win')
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification('MATCH COMPLETE! — Krikbuzz Live AI', {
                body: payload.resultText ?? 'A thrilling match just finished!',
                icon: '/favicon.svg',
                tag: `win-${payload.cycle}`,
              })
            } catch {
              // Ignore notification errors
            }
          }
        }

        return prev
          ? {
              ...prev,
              cycle: payload.cycle,
              currentInnings: payload.currentInnings,
              score: payload.score,
              status: payload.status,
              resultText: payload.resultText,
            }
          : prev
      })
    },
    onChat: (message) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev
        return [...prev, message].slice(-100)
      })
    },
    onLeaderboard: (nextLeaderboard) => {
      setLeaderboard(nextLeaderboard)
    },
    onInningsSummary: (summary: InningsSummary) => {
      setMatch((prev) => {
        if (!prev) return prev
        const filtered = (prev.inningsSummaries ?? []).filter(
          (s) => s.innings !== summary.innings,
        )
        return { ...prev, inningsSummaries: [...filtered, summary] }
      })
    },
  })

  const handleAuthenticated = (newToken: string, newUser: User) => {
    localStorage.setItem(TOKEN_KEY, newToken)
    setToken(newToken)
    setUser(newUser)
  }

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setUser(null)
    setPredictions([])
  }

  const handleToggleWicketAlerts = async () => {
    setAlertNotice(null)
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setAlertNotice('Browser notifications are not supported on this device.')
      return
    }

    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false)
      localStorage.setItem(ALERTS_KEY, 'false')
      return
    }

    if (Notification.permission === 'granted') {
      setWicketAlertsEnabled(true)
      localStorage.setItem(ALERTS_KEY, 'true')
      playMatchChime('six')
      return
    }

    if (Notification.permission === 'denied') {
      setAlertNotice('Notifications are blocked in browser settings.')
      return
    }

    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      setWicketAlertsEnabled(true)
      localStorage.setItem(ALERTS_KEY, 'true')
      playMatchChime('six')
    } else {
      setAlertNotice('Enable notification permission to get wicket alerts.')
    }
  }

  const handleSimulateBall = async () => {
    if (!token) return
    setSimulating(true)
    try {
      await api.simulateBall(MATCH_ID, token)
    } catch {
      // Scoreboard stays live even if manual trigger fails
    } finally {
      setSimulating(false)
    }
  }

  const currentInningsStats = match?.stats?.innings.find(
    (i) => i.innings === match.currentInnings,
  )

  return (
    <div className="layout-root">
      {/* Desktop Left Sidebar (Crickiz / Cricket Now style) */}
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-brand">
          <div className="brand-mark" aria-hidden="true">
            KL
          </div>
          <div>
            <h1>Krikbuzz Live</h1>
            <span>AI Match Centre</span>
          </div>
        </div>

        <div className="sidebar-promo">
          <div className="sidebar-promo-title">⚡ Real-Time WebSocket</div>
          <div className="sidebar-promo-sub">
            Sub-second fan-out with automatic replay using sequence numbers.
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`sidebar-link ${activeTab === item.key ? 'active' : ''}`}
              onClick={() => setActiveTab(item.key)}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.label}</span>
              {item.key === 'feed' && (
                <span className="nav-count">{balls.length}</span>
              )}
              {item.key === 'chat' && (
                <span className="nav-count">{chatMessages.length}</span>
              )}
              {item.key === 'predict' && (
                <span className="nav-count">{leaderboard.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-status-box">
            <div>
              Stream:{' '}
              <strong
                style={{
                  color:
                    wsStatus === 'live'
                      ? '#6ee7b7'
                      : wsStatus === 'offline'
                        ? '#fca5a5'
                        : '#fcd34d',
                }}
              >
                {wsStatus.toUpperCase()}
              </strong>
            </div>
            <div>
              Last seq: <strong>#{match?.lastSeq ?? 0}</strong>
            </div>
            <div>
              Match ID: <strong>{MATCH_ID}</strong>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Main Column */}
      <div className="content-column">
        <header className="topbar">
          <div className="mobile-only-brand">
            <div
              className="brand-mark"
              style={{ width: 30, height: 30, fontSize: 12 }}
              aria-hidden="true"
            >
              KL
            </div>
            <h1>
              Krikbuzz <span className="brand-live-word">Live</span>
            </h1>
          </div>

          <div className="topbar-meta">
            <div className="ist-clock">
              {clockText}
              <small>IST</small>
            </div>
            {match && (
              <div className="topbar-match-summary">
                <strong>{match.title}</strong> · {match.venue}
              </div>
            )}
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className={`btn btn-sm alerts-btn ${wicketAlertsEnabled ? 'btn-accent' : ''}`}
              onClick={() => void handleToggleWicketAlerts()}
              aria-pressed={wicketAlertsEnabled}
              aria-label={wicketAlertsEnabled ? 'Disable match alerts' : 'Enable match alerts'}
              title="Toggle sound & browser notifications for wickets, 6s, 4s, and match wins"
            >
              <span aria-hidden="true">{wicketAlertsEnabled ? '🔔' : '🔕'}</span>
              <span className="alerts-label">{wicketAlertsEnabled ? 'Alerts On' : 'Alerts'}</span>
            </button>
            {user ? (
              <>
                <span className="badge badge-accent user-badge" title={`${user.name} (${user.role})`}>
                  <span className="user-badge-name">{user.name}</span>
                  <span className="user-badge-role"> · {user.role}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-sm logout-btn"
                  onClick={handleLogout}
                  aria-label="Log out"
                >
                  Log out
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setAuthOpen(true)}
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="main-wrap">
          {/* Top Live Ticker Ribbon (GameChat style) */}
          {match && (
            <div className="ticker-strip" aria-label="Live match metrics">
              <span className="ticker-item">
                <span className="pulse-dot" />
                <strong>{match.teams[match.score.battingTeam].shortName}</strong>{' '}
                {match.score.runs}/{match.score.wickets} ({match.score.overs})
              </span>
              <span className="ticker-item">
                CRR <strong>{match.score.runRate.toFixed(2)}</strong>
              </span>
              <span className="ticker-item">
                Cycle <strong>#{match.cycle}</strong>
              </span>
              <span className="ticker-item">
                Seq <strong>#{match.lastSeq}</strong>
              </span>
              <span className="ticker-item">
                Format <strong>{match.format}</strong>
              </span>
              <span className="ticker-item">
                Fans on Board <strong>{leaderboard.length}</strong>
              </span>
            </div>
          )}

          {usingCachedSnapshot && (
            <div className="alert alert-info" role="status">
              Showing your cached offline scorecard snapshot. Reconnect to resume live updates.{' '}
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginLeft: 8 }}
                onClick={() => void loadInitialData()}
              >
                Reconnect
              </button>
            </div>
          )}

          {alertNotice && (
            <div className="alert alert-info" role="status">
              {alertNotice}
            </div>
          )}

          {loadError && (
            <div className="alert alert-error" role="alert">
              {loadError}{' '}
              <button
                type="button"
                className="btn btn-sm"
                style={{ marginLeft: 8 }}
                onClick={() => void loadInitialData()}
              >
                Retry
              </button>
            </div>
          )}

          {loading && !match ? (
            <div className="card empty-state">Connecting to live match…</div>
          ) : match ? (
            <>
              <Scoreboard
                match={match}
                recentBalls={balls}
                wsStatus={wsStatus}
                user={user}
                simulating={simulating}
                onSimulateBall={() => void handleSimulateBall()}
              />

              {match.inningsSummaries && match.inningsSummaries.length > 0 && (
                <section
                  className="card"
                  style={{ marginBottom: 16 }}
                  aria-label="AI Innings Summaries"
                >
                  <div className="card-header">
                    <h3 className="card-title">AI Innings Summary</h3>
                    <span className="badge badge-accent">Highlights</span>
                  </div>
                  {match.inningsSummaries.map((s) => (
                    <div key={s.innings} style={{ marginBottom: 10 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>
                        Innings {s.innings}: {match.teams[s.battingTeam].name}{' '}
                        {s.runs}/{s.wickets} ({s.overs} ov)
                      </div>
                      <p
                        style={{
                          margin: '0 0 6px',
                          fontSize: 13,
                          color: 'var(--text-muted)',
                        }}
                      >
                        {s.summary}
                      </p>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                        {s.highlights.map((h, idx) => (
                          <li key={idx}>{h}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
              )}

              {activeTab === 'feed' && (
                <div className="workspace-grid">
                  {/* Primary Left Column */}
                  <div className="col-stack">
                    <BallFeed balls={balls} loading={loading} />
                    <div className="desktop-only">
                      <GameProgressChart match={match} balls={balls} />
                    </div>
                  </div>

                  {/* Secondary Right Rail */}
                  <div className="col-stack desktop-only">
                    <AskMatchPanel matchId={MATCH_ID} token={token} />
                    <PredictionsPanel
                      match={match}
                      user={user}
                      token={token}
                      predictions={predictions}
                      leaderboard={leaderboard}
                      onPredictionCreated={(p) =>
                        setPredictions((prev) => [p, ...prev])
                      }
                      onRequireAuth={() => setAuthOpen(true)}
                    />
                    <FanChatPanel
                      matchId={MATCH_ID}
                      messages={chatMessages}
                      user={user}
                      token={token}
                      onRequireAuth={() => setAuthOpen(true)}
                      onMessageSent={(msg) =>
                        setChatMessages((prev) =>
                          prev.some((m) => m.id === msg.id)
                            ? prev
                            : [...prev, msg].slice(-100),
                        )
                      }
                    />
                  </div>
                </div>
              )}

              {activeTab === 'scorecard' && (
                <div className="col-stack">
                  <GameProgressChart match={match} balls={balls} />

                  <section className="card" aria-label="Current innings scorecard">
                    <div className="card-header">
                      <h3 className="card-title">
                        Scorecard — Innings {match.currentInnings}
                      </h3>
                      {currentInningsStats && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          Extras: {currentInningsStats.extras.total}
                        </span>
                      )}
                    </div>

                    {!currentInningsStats ||
                    currentInningsStats.batters.length === 0 ? (
                      <div className="empty-state">
                        Scorecard updates after the first ball.
                      </div>
                    ) : (
                      <div className="scorecard-tables-grid">
                        <table className="stats-table">
                          <thead>
                            <tr>
                              <th>Batter</th>
                              <th className="num">R</th>
                              <th className="num">B</th>
                              <th className="num">4s</th>
                              <th className="num">6s</th>
                              <th className="num">SR</th>
                            </tr>
                          </thead>
                          <tbody>
                            {currentInningsStats.batters.map((b) => (
                              <tr key={b.name}>
                                <td>
                                  <strong>{b.name}</strong>
                                  {b.isOut ? (
                                    <div
                                      style={{
                                        fontSize: 10.5,
                                        color: 'var(--text-muted)',
                                      }}
                                    >
                                      {b.dismissal}
                                    </div>
                                  ) : (
                                    <span style={{ color: 'var(--live)' }}> *</span>
                                  )}
                                </td>
                                <td className="num">
                                  <strong>{b.runs}</strong>
                                </td>
                                <td className="num">{b.balls}</td>
                                <td className="num">{b.fours}</td>
                                <td className="num">{b.sixes}</td>
                                <td className="num">{b.strikeRate.toFixed(0)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        <table className="stats-table">
                          <thead>
                            <tr>
                              <th>Bowler</th>
                              <th className="num">O</th>
                              <th className="num">R</th>
                              <th className="num">W</th>
                              <th className="num">Econ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {currentInningsStats.bowlers.map((bw) => (
                              <tr key={bw.name}>
                                <td>{bw.name}</td>
                                <td className="num">{bw.overs}</td>
                                <td className="num">{bw.runsConceded}</td>
                                <td className="num">
                                  <strong>{bw.wickets}</strong>
                                </td>
                                <td className="num">{bw.economy.toFixed(2)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>
              )}

              {activeTab === 'predict' && (
                <div className="focused-panel">
                  <PredictionsPanel
                    match={match}
                    user={user}
                    token={token}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    onPredictionCreated={(p) =>
                      setPredictions((prev) => [p, ...prev])
                    }
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                </div>
              )}

              {activeTab === 'chat' && (
                <div className="focused-panel chat-focused">
                  <FanChatPanel
                    matchId={MATCH_ID}
                    messages={chatMessages}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthOpen(true)}
                    onMessageSent={(msg) =>
                      setChatMessages((prev) =>
                        prev.some((m) => m.id === msg.id)
                          ? prev
                          : [...prev, msg].slice(-100),
                      )
                    }
                  />
                </div>
              )}

              {activeTab === 'ask' && (
                <div className="focused-panel">
                  <AskMatchPanel matchId={MATCH_ID} token={token} />
                </div>
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (eSportBuzz style) */}
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`bottom-nav-btn ${activeTab === item.key ? 'active' : ''}`}
            onClick={() => setActiveTab(item.key)}
            aria-current={activeTab === item.key ? 'page' : undefined}
          >
            <span className="bottom-nav-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  )
}

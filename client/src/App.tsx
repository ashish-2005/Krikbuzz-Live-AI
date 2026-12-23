import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './api'
import { AskMatchPanel } from './components/AskMatchPanel'
import { AuthModal } from './components/AuthModal'
import { BallFeed } from './components/BallFeed'
import { FanChatPanel } from './components/FanChatPanel'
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

type MobileTab = 'feed' | 'scorecard' | 'predict' | 'chat' | 'ask'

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
  const [activeTab, setActiveTab] = useState<MobileTab>('feed')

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

    const startSeq = Math.max(0, matchRes.match.lastSeq - 30)
    const ballsRes = await api.getBalls(MATCH_ID, startSeq, 50)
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
      })
      .catch((err: unknown) => {
        if (cancelled) return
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
        return [ball, ...prev].slice(0, 80)
      })
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              lastSeq: Math.max(prev.lastSeq, ball.seq),
            }
          : prev,
      )
      // Refresh scorecard stats periodically on wickets or over completion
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
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              cycle: payload.cycle,
              currentInnings: payload.currentInnings,
              score: payload.score,
              status: payload.status,
              resultText: payload.resultText,
            }
          : prev,
      )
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
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            KL
          </div>
          <div>
            <h1>Krikbuzz Live AI</h1>
            <p>Real-time match centre</p>
          </div>
        </div>

        <div className="topbar-actions">
          {user ? (
            <>
              <span className="badge badge-accent">
                {user.name} · {user.role}
              </span>
              <button type="button" className="btn btn-sm" onClick={handleLogout}>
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

      <main>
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
              <section className="card" style={{ marginBottom: 16 }} aria-label="AI Innings Summaries">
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
                    <p style={{ margin: '0 0 6px', fontSize: 13, color: 'var(--text-muted)' }}>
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

            <nav className="mobile-tabs" aria-label="Match sections">
              {(
                [
                  ['feed', 'Feed'],
                  ['scorecard', 'Stats'],
                  ['predict', 'Predict'],
                  ['chat', 'Chat'],
                  ['ask', 'Ask AI'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`tab-btn ${activeTab === key ? 'active' : ''}`}
                  onClick={() => setActiveTab(key)}
                >
                  {label}
                </button>
              ))}
            </nav>

            <div className="workspace-grid">
              <div className="col-stack">
                <div className={activeTab !== 'feed' ? 'panel-hidden-mobile' : ''}>
                  <BallFeed balls={balls} loading={loading} />
                </div>

                <div className={activeTab !== 'scorecard' ? 'panel-hidden-mobile' : ''}>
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

                    {!currentInningsStats || currentInningsStats.batters.length === 0 ? (
                      <div className="empty-state">Scorecard updates after the first ball.</div>
                    ) : (
                      <>
                        <table className="stats-table" style={{ marginBottom: 14 }}>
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
                                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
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
                      </>
                    )}
                  </section>
                </div>
              </div>

              <div className="col-stack">
                <div className={activeTab !== 'ask' ? 'panel-hidden-mobile' : ''}>
                  <AskMatchPanel matchId={MATCH_ID} token={token} />
                </div>

                <div className={activeTab !== 'predict' ? 'panel-hidden-mobile' : ''}>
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

                <div className={activeTab !== 'chat' ? 'panel-hidden-mobile' : ''}>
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
            </div>
          </>
        ) : null}
      </main>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  )
}

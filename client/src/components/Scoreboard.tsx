import type { BallEvent, Match, User } from '../types'
import type { SocketStatus } from '../hooks/useMatchSocket'

interface ScoreboardProps {
  match: Match
  recentBalls: BallEvent[]
  wsStatus: SocketStatus
  user: User | null
  simulating: boolean
  onSimulateBall: () => void
}

const getBallPillClass = (ball: BallEvent): string => {
  if (ball.isWicket) return 'ball-pill wicket'
  if (ball.extrasType === 'wide' || ball.extrasType === 'noball') return 'ball-pill extra'
  if (ball.runsBat === 6) return 'ball-pill six'
  if (ball.runsBat === 4) return 'ball-pill four'
  return 'ball-pill'
}

const formatBallLabel = (ball: BallEvent): string => {
  if (ball.isWicket) return 'W'
  if (ball.extrasType === 'wide') return `${ball.runsTotal}wd`
  if (ball.extrasType === 'noball') return `${ball.runsTotal}nb`
  if (ball.extrasType === 'bye') return `${ball.runsTotal}b`
  if (ball.extrasType === 'legbye') return `${ball.runsTotal}lb`
  return String(ball.runsBat)
}

export function Scoreboard({
  match,
  recentBalls,
  wsStatus,
  user,
  simulating,
  onSimulateBall,
}: ScoreboardProps) {
  const battingTeam = match.teams[match.score.battingTeam]
  const bowlingTeam = match.teams[match.score.bowlingTeam]

  const statusBadge =
    wsStatus === 'live' ? (
      <span className="badge badge-live" aria-label="WebSocket live">
        <span className="pulse-dot" /> Live
      </span>
    ) : wsStatus === 'reconnecting' || wsStatus === 'connecting' ? (
      <span className="badge badge-warn">Reconnecting…</span>
    ) : (
      <span className="badge badge-danger">Offline</span>
    )

  const targetNeeded =
    match.score.target !== null
      ? Math.max(0, match.score.target - match.score.runs)
      : null

  return (
    <section
      className="card scoreboard"
      aria-label="Live scoreboard"
      aria-live="polite"
    >
      <div className="score-top">
        <div>
          <h2 className="match-title">{match.title}</h2>
          <div className="match-meta">
            {match.venue} · {match.format} ({match.oversLimit} overs) · Cycle #{match.cycle}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {statusBadge}
          {user?.role === 'admin' && (
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={onSimulateBall}
              disabled={simulating}
            >
              {simulating ? 'Bowling…' : 'Bowl Next Ball'}
            </button>
          )}
        </div>
      </div>

      <div className="score-main">
        <div className="score-team">
          <span className="team-code">{battingTeam.shortName}</span>
          <span className="score-number">
            {match.score.runs}/{match.score.wickets}
          </span>
          <span className="score-overs">({match.score.overs} ov)</span>
        </div>

        <div className="score-stats-row">
          <span>
            CRR: <strong>{match.score.runRate.toFixed(2)}</strong>
          </span>
          <span>
            Innings: <strong>{match.currentInnings}/2</strong>
          </span>
          <span>
            Bowl: <strong>{bowlingTeam.shortName}</strong>
          </span>
          {match.score.target !== null && (
            <span>
              Target: <strong>{match.score.target}</strong>
              {targetNeeded !== null && match.status === 'live'
                ? ` (Need ${targetNeeded})`
                : ''}
            </span>
          )}
        </div>
      </div>

      {match.resultText && (
        <div className="alert alert-info" style={{ marginTop: 12, marginBottom: 0 }}>
          {match.resultText}
        </div>
      )}

      <div className="recent-strip">
        <span className="strip-label">Recent</span>
        {recentBalls.length === 0 ? (
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Waiting for first delivery…
          </span>
        ) : (
          recentBalls.slice(0, 12).map((ball) => (
            <span
              key={ball.seq}
              className={getBallPillClass(ball)}
              title={`Over ${ball.over - 1}.${ball.ballInOver} — ${ball.commentary}`}
            >
              {formatBallLabel(ball)}
            </span>
          ))
        )}
      </div>
    </section>
  )
}

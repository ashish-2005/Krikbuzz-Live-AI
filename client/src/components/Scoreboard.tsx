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

const getFlasherClass = (ball: BallEvent | undefined): string => {
  if (!ball) return 'last-ball-flasher'
  if (ball.isWicket) return 'last-ball-flasher wicket'
  if (ball.extrasType === 'wide' || ball.extrasType === 'noball') return 'last-ball-flasher extra'
  if (ball.runsBat === 6) return 'last-ball-flasher six'
  if (ball.runsBat === 4) return 'last-ball-flasher four'
  return 'last-ball-flasher'
}

const formatBallLabel = (ball: BallEvent): string => {
  if (ball.isWicket) return 'W'
  if (ball.extrasType === 'wide') return `${ball.runsTotal}wd`
  if (ball.extrasType === 'noball') return `${ball.runsTotal}nb`
  if (ball.extrasType === 'bye') return `${ball.runsTotal}b`
  if (ball.extrasType === 'legbye') return `${ball.runsTotal}lb`
  return String(ball.runsBat)
}

const getFlasherCaption = (ball: BallEvent | undefined): string => {
  if (!ball) return 'Ready'
  if (ball.isWicket) return 'Wicket'
  if (ball.runsBat === 6) return 'Maximum'
  if (ball.runsBat === 4) return 'Four'
  if (ball.extrasType === 'wide') return 'Wide'
  if (ball.extrasType === 'noball') return 'No Ball'
  if (ball.runsTotal === 0) return 'Dot Ball'
  return ball.runsTotal === 1 ? 'Single' : `${ball.runsTotal} Runs`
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
  const latestBall = recentBalls[0]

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

  const totalBallsLimit = match.oversLimit * 6
  const ballsRemaining = Math.max(0, totalBallsLimit - match.score.legalBalls)
  const targetNeeded =
    match.score.target !== null
      ? Math.max(0, match.score.target - match.score.runs)
      : null
  const requiredRunRate =
    targetNeeded !== null && ballsRemaining > 0
      ? ((targetNeeded / ballsRemaining) * 6).toFixed(2)
      : null

  // Active crease players from computed stats or latest ball
  const currentInnStats = match.stats?.innings.find(
    (i) => i.innings === match.currentInnings,
  )
  const strikerStat = latestBall
    ? currentInnStats?.batters.find((b) => b.name === latestBall.batter)
    : currentInnStats?.batters.find((b) => !b.isOut)
  const nonStrikerStat = latestBall
    ? currentInnStats?.batters.find((b) => b.name === latestBall.nonStriker)
    : currentInnStats?.batters.filter((b) => !b.isOut)[1]
  const bowlerStat = latestBall
    ? currentInnStats?.bowlers.find((b) => b.name === latestBall.bowler)
    : currentInnStats?.bowlers[currentInnStats.bowlers.length - 1]

  // Simple live momentum estimate (deterministic from run rate / target / wickets)
  const homeShare = (() => {
    if (match.score.target !== null && match.score.target > 0) {
      const rrRatio = match.score.runRate / Math.max(Number(requiredRunRate) || 1, 1)
      const awayWin = Math.min(92, Math.max(8, Math.round(50 + (rrRatio - 1) * 32 - match.score.wickets * 4)))
      return 100 - awayWin
    }
    const battingStrength = Math.min(82, Math.max(22, Math.round(50 + (match.score.runRate - 7.5) * 5 - match.score.wickets * 4)))
    return match.score.battingTeam === 'home' ? battingStrength : 100 - battingStrength
  })()
  const awayShare = 100 - homeShare

  // Group recent balls into This Over & Last Over
  const thisInningsBalls = recentBalls
    .filter((b) => b.cycle === match.cycle && b.innings === match.currentInnings)
    .sort((a, b) => a.seq - b.seq)
  const distinctOvers = Array.from(new Set(thisInningsBalls.map((b) => b.over))).sort(
    (a, b) => a - b,
  )
  const activeOverNum = distinctOvers[distinctOvers.length - 1]
  const prevOverNum = distinctOvers[distinctOvers.length - 2]

  const thisOverBalls = activeOverNum
    ? thisInningsBalls.filter((b) => b.over === activeOverNum)
    : []
  const prevOverBalls = prevOverNum
    ? thisInningsBalls.filter((b) => b.over === prevOverNum)
    : []
  const thisOverRuns = thisOverBalls.reduce((sum, b) => sum + b.runsTotal, 0)
  const prevOverRuns = prevOverBalls.reduce((sum, b) => sum + b.runsTotal, 0)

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
            {match.venue} · {match.format} ({match.oversLimit} ov) · Cycle #{match.cycle}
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

      <div className="score-hero-grid">
        {/* Left: Team & Live Score */}
        <div className="team-score-block">
          <div
            className="team-crest"
            style={{
              background: `linear-gradient(135deg, ${battingTeam.color}, #0f172a)`,
            }}
            aria-hidden="true"
          >
            {battingTeam.shortName}
          </div>
          <div>
            <div className="team-label-row">
              <span>{battingTeam.name}</span>
              <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                vs {bowlingTeam.shortName}
              </span>
            </div>
            <div className="score-number-row">
              <span className="score-number">
                {match.score.runs}-{match.score.wickets}
              </span>
              <span className="score-overs">{match.score.overs}</span>
            </div>
          </div>
        </div>

        {/* Center: CREX-style Last Ball Flasher */}
        <div className={getFlasherClass(latestBall)} aria-label="Latest ball outcome">
          <span className="flasher-value">
            {latestBall ? formatBallLabel(latestBall) : '—'}
          </span>
          <span className="flasher-label">{getFlasherCaption(latestBall)}</span>
        </div>

        {/* Right: Rates & Target */}
        <div className="score-rates-block">
          <span>
            CRR: <strong>{match.score.runRate.toFixed(2)}</strong>
            {requiredRunRate !== null && (
              <>
                {' '}
                · RRR: <strong>{requiredRunRate}</strong>
              </>
            )}
          </span>
          <span>
            Innings: <strong>{match.currentInnings}/2</strong> · Balls left:{' '}
            <strong>{ballsRemaining}</strong>
          </span>
          {match.score.target !== null && targetNeeded !== null && match.status === 'live' && (
            <span className="chase-callout">
              Need {targetNeeded} runs from {ballsRemaining} balls
            </span>
          )}
        </div>
      </div>

      {match.resultText && (
        <div className="alert alert-info" style={{ marginTop: 12, marginBottom: 0 }}>
          {match.resultText}
        </div>
      )}

      {/* Active Crease Players */}
      {(latestBall || currentInnStats) && (
        <div className="crease-strip">
          <div className="crease-player">
            <div>
              <div className="crease-role">Striker *</div>
              <div className="crease-name">
                {strikerStat?.name ?? latestBall?.batter ?? '—'}
              </div>
            </div>
            <div className="crease-stat">
              {strikerStat ? strikerStat.runs : 0}
              <small>({strikerStat ? strikerStat.balls : 0})</small>
            </div>
          </div>

          <div className="crease-player">
            <div>
              <div className="crease-role">Non-Striker</div>
              <div className="crease-name">
                {nonStrikerStat?.name ?? latestBall?.nonStriker ?? '—'}
              </div>
            </div>
            <div className="crease-stat">
              {nonStrikerStat ? nonStrikerStat.runs : 0}
              <small>({nonStrikerStat ? nonStrikerStat.balls : 0})</small>
            </div>
          </div>

          <div className="crease-player">
            <div>
              <div className="crease-role">Bowling</div>
              <div className="crease-name">
                {bowlerStat?.name ?? latestBall?.bowler ?? '—'}
              </div>
            </div>
            <div className="crease-stat">
              {bowlerStat ? `${bowlerStat.wickets}-${bowlerStat.runsConceded}` : '0-0'}
              <small>({bowlerStat ? bowlerStat.overs : '0.0'})</small>
            </div>
          </div>
        </div>
      )}

      {/* Win Momentum Bar */}
      <div className="momentum-wrap">
        <div className="momentum-labels">
          <span style={{ color: '#7dd3fc' }}>
            {match.teams.home.shortName} {homeShare}%
          </span>
          <span>Live Win Momentum</span>
          <span style={{ color: '#fcd34d' }}>
            {awayShare}% {match.teams.away.shortName}
          </span>
        </div>
        <div className="momentum-bar" role="img" aria-label={`Momentum: ${match.teams.home.shortName} ${homeShare}% vs ${match.teams.away.shortName} ${awayShare}%`}>
          <div className="momentum-home" style={{ width: `${homeShare}%` }} />
          <div className="momentum-away" style={{ width: `${awayShare}%` }} />
        </div>
      </div>

      {/* Over-by-over ball pills */}
      <div className="recent-strip">
        {prevOverBalls.length > 0 && (
          <div className="over-group">
            <span className="strip-label">Over {prevOverNum}:</span>
            {prevOverBalls.map((ball) => (
              <span
                key={ball.seq}
                className={getBallPillClass(ball)}
                title={`Over ${ball.over - 1}.${ball.ballInOver} — ${ball.commentary}`}
              >
                {formatBallLabel(ball)}
              </span>
            ))}
            <span className="over-total">= {prevOverRuns}</span>
          </div>
        )}

        <div className="over-group">
          <span className="strip-label">
            {activeOverNum ? `This Over (${activeOverNum}):` : 'Recent:'}
          </span>
          {thisOverBalls.length === 0 ? (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Waiting for first delivery…
            </span>
          ) : (
            <>
              {thisOverBalls.map((ball) => (
                <span
                  key={ball.seq}
                  className={getBallPillClass(ball)}
                  title={`Over ${ball.over - 1}.${ball.ballInOver} — ${ball.commentary}`}
                >
                  {formatBallLabel(ball)}
                </span>
              ))}
              <span className="over-total">= {thisOverRuns}</span>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

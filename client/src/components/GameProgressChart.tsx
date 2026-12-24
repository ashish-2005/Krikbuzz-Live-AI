import type { BallEvent, Match } from '../types'

interface GameProgressChartProps {
  match: Match
  balls: BallEvent[]
}

interface OverPoint {
  over: number
  runsInOver: number
  cumulativeRuns: number
  wicketsInOver: number
}

export function GameProgressChart({ match, balls }: GameProgressChartProps) {
  const inningsBalls = balls
    .filter((b) => b.cycle === match.cycle && b.innings === match.currentInnings)
    .sort((a, b) => a.seq - b.seq)

  const overMap = new Map<number, { runs: number; wickets: number; maxTotal: number }>()
  for (const ball of inningsBalls) {
    const existing = overMap.get(ball.over) ?? { runs: 0, wickets: 0, maxTotal: 0 }
    existing.runs += ball.runsTotal
    if (ball.isWicket) existing.wickets += 1
    existing.maxTotal = Math.max(existing.maxTotal, ball.scoreAfter.runs)
    overMap.set(ball.over, existing)
  }

  const points: OverPoint[] = Array.from(overMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, val]) => ({
      over,
      runsInOver: val.runs,
      cumulativeRuns: val.maxTotal,
      wicketsInOver: val.wickets,
    }))

  const width = 560
  const height = 210
  const padL = 36
  const padR = 16
  const padT = 18
  const padB = 28
  const plotW = width - padL - padR
  const plotH = height - padT - padB

  const maxRuns = Math.max(
    40,
    ...points.map((p) => p.cumulativeRuns),
    match.score.target ?? 0,
  )
  const maxOverRun = Math.max(12, ...points.map((p) => p.runsInOver))
  const maxOvers = Math.max(points.length > 0 ? points[points.length - 1].over : 6, 6)

  const xFor = (over: number) =>
    padL + ((over - (points[0]?.over ?? 1) + 0.5) / Math.max(1, maxOvers - (points[0]?.over ?? 1) + 1)) * plotW
  const yForCum = (runs: number) => padT + plotH - (runs / maxRuns) * plotH
  const barHFor = (runs: number) => (runs / maxOverRun) * (plotH * 0.42)

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(p.over).toFixed(1)} ${yForCum(p.cumulativeRuns).toFixed(1)}`)
    .join(' ')

  const gridLevels = [0, 0.25, 0.5, 0.75, 1]

  return (
    <section className="card" aria-label="Game progress chart">
      <div className="card-header">
        <h3 className="card-title">Game Progress — Innings {match.currentInnings}</h3>
        <div className="chart-legend">
          <span>
            <span className="legend-dot" style={{ background: '#38bdf8' }} />
            Cumulative
          </span>
          <span>
            <span className="legend-dot" style={{ background: '#10b981' }} />
            Runs/Over
          </span>
          <span>
            <span className="legend-dot" style={{ background: '#ef4444' }} />
            Wicket
          </span>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="empty-state">Chart updates automatically once balls arrive.</div>
      ) : (
        <div className="chart-box">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="chart-svg"
            role="img"
            aria-label="Live cumulative runs and runs per over chart"
          >
            {/* Horizontal grid lines */}
            {gridLevels.map((lvl) => {
              const y = padT + plotH - lvl * plotH
              const label = Math.round(lvl * maxRuns)
              return (
                <g key={lvl}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="#1e2a3f"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#8b9bb4"
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                  >
                    {label}
                  </text>
                </g>
              )
            })}

            {/* Runs per over bars */}
            {points.map((p) => {
              const cx = xFor(p.over)
              const bh = Math.max(3, barHFor(p.runsInOver))
              const barW = Math.min(18, Math.max(6, plotW / Math.max(points.length * 1.9, 6)))
              return (
                <g key={`bar-${p.over}`}>
                  <rect
                    x={cx - barW / 2}
                    y={padT + plotH - bh}
                    width={barW}
                    height={bh}
                    rx={3}
                    fill={p.wicketsInOver > 0 ? 'rgba(239, 68, 68, 0.55)' : 'rgba(16, 185, 129, 0.45)'}
                  />
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fill="#8b9bb4"
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                  >
                    O{p.over}
                  </text>
                </g>
              )
            })}

            {/* Cumulative line */}
            {points.length > 1 && (
              <path
                d={linePath}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Cumulative dots + wicket markers */}
            {points.map((p) => {
              const cx = xFor(p.over)
              const cy = yForCum(p.cumulativeRuns)
              return (
                <g key={`dot-${p.over}`}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={p.wicketsInOver > 0 ? 5 : 3.5}
                    fill={p.wicketsInOver > 0 ? '#ef4444' : '#38bdf8'}
                    stroke="#0b0f17"
                    strokeWidth="1.5"
                  />
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </section>
  )
}

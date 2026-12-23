import type { BallEvent } from '../types'

interface BallFeedProps {
  balls: BallEvent[]
  loading: boolean
}

const pillClass = (ball: BallEvent): string => {
  if (ball.isWicket) return 'ball-pill wicket'
  if (ball.extrasType === 'wide' || ball.extrasType === 'noball') return 'ball-pill extra'
  if (ball.runsBat === 6) return 'ball-pill six'
  if (ball.runsBat === 4) return 'ball-pill four'
  return 'ball-pill'
}

const badgeText = (ball: BallEvent): string => {
  if (ball.isWicket) return 'W'
  if (ball.extrasType === 'wide') return `${ball.runsTotal}wd`
  if (ball.extrasType === 'noball') return `${ball.runsTotal}nb`
  if (ball.extrasType === 'bye') return `${ball.runsTotal}b`
  if (ball.extrasType === 'legbye') return `${ball.runsTotal}lb`
  return String(ball.runsBat)
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  return (
    <section className="card" aria-label="Ball-by-ball commentary feed">
      <div className="card-header">
        <h3 className="card-title">Ball-by-Ball Feed</h3>
        <span className="badge badge-accent">{balls.length} balls</span>
      </div>

      {loading ? (
        <div className="empty-state">Loading live feed…</div>
      ) : balls.length === 0 ? (
        <div className="empty-state">
          No deliveries yet. Waiting for the simulator to bowl the next ball.
        </div>
      ) : (
        <div className="feed-list">
          {balls.map((ball) => (
            <article key={ball.seq} className="feed-item">
              <div className="feed-meta">
                <span className={pillClass(ball)}>{badgeText(ball)}</span>
                <span className="feed-over">
                  {ball.over - 1}.{ball.ballInOver}
                </span>
              </div>
              <div>
                <p className="feed-text">{ball.commentary}</p>
                {ball.aiCommentary && (
                  <p className="feed-ai">
                    <strong>AI:</strong> {ball.aiCommentary}
                  </p>
                )}
                <div className="feed-score">
                  #{ball.seq} · {ball.batter} vs {ball.bowler} · Score{' '}
                  {ball.scoreAfter.runs}/{ball.scoreAfter.wickets} ({ball.scoreAfter.overs} ov)
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

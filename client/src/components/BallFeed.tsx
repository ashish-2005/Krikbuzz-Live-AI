import { useState } from 'react'
import type { BallEvent } from '../types'

interface BallFeedProps {
  balls: BallEvent[]
  loading: boolean
}

type FeedFilter = 'all' | 'wickets' | 'fours' | 'sixes' | 'extras'

const FILTERS: ReadonlyArray<{ key: FeedFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'wickets', label: 'W' },
  { key: 'sixes', label: '6s' },
  { key: 'fours', label: '4s' },
  { key: 'extras', label: 'Extras' },
]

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
  const [filter, setFilter] = useState<FeedFilter>('all')

  const filteredBalls = balls.filter((ball) => {
    if (filter === 'wickets') return ball.isWicket
    if (filter === 'sixes') return ball.runsBat === 6
    if (filter === 'fours') return ball.runsBat === 4
    if (filter === 'extras') return ball.extrasType !== 'none'
    return true
  })

  return (
    <section className="card" aria-label="Ball-by-ball commentary feed">
      <div className="card-header">
        <h3 className="card-title">Live Commentary</h3>
        <span className="badge badge-accent">{filteredBalls.length} balls</span>
      </div>

      <div className="chip-row" role="group" aria-label="Filter commentary">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`chip ${filter === f.key ? 'active' : ''}`}
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="empty-state">Loading live feed…</div>
      ) : filteredBalls.length === 0 ? (
        <div className="empty-state">
          {balls.length === 0
            ? 'No deliveries yet. Waiting for the simulator to bowl the next ball.'
            : 'No balls match this filter yet.'}
        </div>
      ) : (
        <div className="feed-list">
          {filteredBalls.map((ball, idx) => {
            const isOverEnd =
              filter === 'all' &&
              ball.isLegal &&
              ball.legalBallsAfter > 0 &&
              ball.legalBallsAfter % 6 === 0 &&
              idx >= 0

            return (
              <div key={ball.seq} style={{ display: 'grid', gap: 8 }}>
                {isOverEnd && (
                  <div className="over-divider">
                    <span>
                      End of Over <strong>{ball.over}</strong>
                    </span>
                    <span>
                      Score <strong>{ball.scoreAfter.runs}/{ball.scoreAfter.wickets}</strong> · CRR{' '}
                      <strong>{ball.scoreAfter.runRate.toFixed(2)}</strong>
                    </span>
                  </div>
                )}

                <article className="feed-item">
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
                      #{ball.seq} · {ball.batter} vs {ball.bowler} ·{' '}
                      {ball.scoreAfter.runs}/{ball.scoreAfter.wickets} ({ball.scoreAfter.overs} ov)
                    </div>
                  </div>
                </article>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

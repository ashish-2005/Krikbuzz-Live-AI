import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type {
  LeaderboardEntry,
  Match,
  Prediction,
  PredictionBucket,
  User,
} from '../types'

interface PredictionsPanelProps {
  match: Match
  user: User | null
  token: string | null
  predictions: Prediction[]
  leaderboard: LeaderboardEntry[]
  onPredictionCreated: (prediction: Prediction) => void
  onRequireAuth: () => void
}

const BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+']

export function PredictionsPanel({
  match,
  user,
  token,
  predictions,
  leaderboard,
  onPredictionCreated,
  onRequireAuth,
}: PredictionsPanelProps) {
  const nextOpenOver = Math.min(
    match.oversLimit,
    Math.floor(match.score.legalBalls / 6) + 2,
  )
  const [selectedOver, setSelectedOver] = useState<number>(nextOpenOver)
  const [bucket, setBucket] = useState<PredictionBucket>('6-10')
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !token) {
      onRequireAuth()
      return
    }

    setFeedback(null)
    setSubmitting(true)
    try {
      const { prediction } = await api.submitPrediction(match.matchId, token, {
        innings: match.currentInnings,
        over: selectedOver,
        bucket,
      })
      onPredictionCreated(prediction)
      setFeedback({
        type: 'success',
        text: `Locked in "${bucket}" for Innings ${prediction.innings}, Over ${prediction.over}.`,
      })
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : 'Could not save prediction.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="card" aria-label="Over predictions and leaderboard">
      <div className="card-header">
        <h3 className="card-title">Predict Next Over</h3>
        <span className="badge badge-live">10 exact · 3 near</span>
      </div>

      {feedback && (
        <div
          className={`alert ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}
          role="alert"
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label
            htmlFor="predict-over"
            style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}
          >
            Innings {match.currentInnings} · Over
          </label>
          <input
            id="predict-over"
            className="input"
            type="number"
            min={1}
            max={match.oversLimit}
            value={selectedOver}
            onChange={(e) => setSelectedOver(Number(e.target.value))}
            style={{ maxWidth: 84 }}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSelectedOver(nextOpenOver)}
          >
            Next ({nextOpenOver})
          </button>
        </div>

        <div className="bucket-grid" role="group" aria-label="Predicted runs bucket">
          {BUCKETS.map((b) => (
            <button
              key={b}
              type="button"
              className={`bucket-btn ${bucket === b ? 'selected' : ''}`}
              onClick={() => setBucket(b)}
              aria-pressed={bucket === b}
            >
              {b} runs
            </button>
          ))}
        </div>

        <button
          type="submit"
          className="btn btn-primary"
          style={{ width: '100%' }}
          disabled={submitting}
        >
          {!user
            ? 'Sign in to Predict'
            : submitting
              ? 'Saving…'
              : `Lock Prediction (${bucket})`}
        </button>
      </form>

      {predictions.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h4 className="card-title" style={{ fontSize: 13, marginBottom: 6 }}>
            Your Picks
          </h4>
          <table className="stats-table">
            <thead>
              <tr>
                <th>Over</th>
                <th>Pick</th>
                <th>Actual</th>
                <th className="num">Pts</th>
              </tr>
            </thead>
            <tbody>
              {predictions.slice(0, 5).map((p) => (
                <tr key={p._id}>
                  <td>
                    I{p.innings}·O{p.over}
                  </td>
                  <td>{p.bucket}</td>
                  <td>{p.status === 'scored' ? `${p.actualRuns} (${p.actualBucket})` : 'Pending'}</td>
                  <td className="num">{p.status === 'scored' ? p.pointsAwarded : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        <div className="card-header" style={{ marginBottom: 6 }}>
          <h4 className="card-title" style={{ fontSize: 13 }}>
            Leaderboard
          </h4>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Live rankings
          </span>
        </div>
        {leaderboard.length === 0 ? (
          <div className="empty-state" style={{ padding: '14px 8px' }}>
            No scored predictions yet. Be the first on the board!
          </div>
        ) : (
          <table className="stats-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Fan</th>
                <th className="num">Exact</th>
                <th className="num">Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.slice(0, 10).map((entry) => (
                <tr key={entry.userId}>
                  <td>{entry.rank}</td>
                  <td>{entry.name}</td>
                  <td className="num">{entry.exactHits}</td>
                  <td className="num">
                    <strong>{entry.points}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

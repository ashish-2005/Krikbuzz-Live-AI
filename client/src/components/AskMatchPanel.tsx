import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { AskResponse } from '../types'

interface AskMatchPanelProps {
  matchId: string
  token: string | null
}

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the top wicket taker?',
  'What is the current score?',
  'Extras breakdown?',
]

export function AskMatchPanel({ matchId, token }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<AskResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim()
    if (!trimmed) return

    setQuestion(trimmed)
    setError(null)
    setAsking(true)
    try {
      const res = await api.askMatch(matchId, trimmed, token)
      setAnswer(res)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not reach Ask the Match.',
      )
    } finally {
      setAsking(false)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submitQuestion(question)
  }

  return (
    <section className="card" aria-label="Ask the match AI assistant">
      <div className="card-header">
        <h3 className="card-title">Ask the Match</h3>
        <span className="badge badge-accent">Grounded AI</span>
      </div>

      <div className="chip-row">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="chip"
            onClick={() => void submitQuestion(q)}
          >
            {q}
          </button>
        ))}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          className="input"
          type="text"
          maxLength={300}
          placeholder="Ask about score, batters, bowlers, extras…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-accent btn-sm"
          disabled={asking}
        >
          {asking ? '…' : 'Ask'}
        </button>
      </form>

      {error && (
        <div className="alert alert-error" style={{ marginTop: 10, marginBottom: 0 }} role="alert">
          {error}
        </div>
      )}

      {answer && (
        <div className="alert alert-info" style={{ marginTop: 10, marginBottom: 0 }}>
          <div style={{ marginBottom: 4 }}>{answer.answer}</div>
          <div style={{ fontSize: 11, opacity: 0.85 }}>
            Source: {answer.source === 'deterministic' ? 'Verified match stats' : 'Grounded LLM'}
          </div>
        </div>
      )}
    </section>
  )
}

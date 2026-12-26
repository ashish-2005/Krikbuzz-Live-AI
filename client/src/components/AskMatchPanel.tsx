import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { AskResponse } from '../types'

interface AskMatchPanelProps {
  matchId: string
  token: string | null
}

interface SpeechRecognitionAlternativeLike {
  transcript: string
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike
  isFinal: boolean
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>
}

interface SpeechRecognitionErrorEventLike {
  error: string
}

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

const getSpeechRecognitionCtor = (): SpeechRecognitionCtor | null => {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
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

  const [listening, setListening] = useState(false)
  const [speakAnswer, setSpeakAnswer] = useState(false)
  const [voiceSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()))
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const speakAnswerRef = useRef(speakAnswer)

  useEffect(() => {
    speakAnswerRef.current = speakAnswer
  }, [speakAnswer])

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop()
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const readAloud = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-IN'
    utterance.rate = 1.02
    window.speechSynthesis.speak(utterance)
  }

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim()
    if (!trimmed) return

    setQuestion(trimmed)
    setError(null)
    setAsking(true)
    try {
      const res = await api.askMatch(matchId, trimmed, token)
      setAnswer(res)
      if (speakAnswerRef.current) {
        readAloud(res.answer)
      }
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

  const handleToggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }

    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.')
      return
    }

    setError(null)
    setQuestion('')
    const recognition = new Ctor()
    recognition.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-IN'
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    let finalTranscript = ''
    let latestTranscript = ''
    let hadError = false

    recognition.onresult = (event) => {
      let combined = ''
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i]
        combined += res[0].transcript
        if (res.isFinal) {
          finalTranscript = combined.trim()
        }
      }
      latestTranscript = combined.trim()
      setQuestion(latestTranscript)
    }

    recognition.onerror = (event) => {
      hadError = true
      setListening(false)
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError('Microphone permission denied. Click the lock icon in your address bar and allow Microphone access.')
      } else if (event.error === 'no-speech') {
        setError('No speech detected. Speak clearly near your mic and try again.')
      } else if (event.error === 'network') {
        setError('Speech service needs an internet connection (or try typing your question).')
      } else if (event.error === 'audio-capture') {
        setError('No microphone detected. Check your mic input device in Windows settings.')
      } else if (event.error !== 'aborted') {
        setError(`Voice error: ${event.error}`)
      }
    }

    recognition.onend = () => {
      setListening(false)
      const toAsk = finalTranscript || latestTranscript
      if (!hadError && toAsk) {
        void submitQuestion(toAsk)
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
      setError('Could not start voice recognition. Refresh the page and try again.')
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${speakAnswer ? 'btn-accent' : ''}`}
            onClick={() => {
              setSpeakAnswer((prev) => {
                const next = !prev
                if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel()
                }
                return next
              })
            }}
            aria-pressed={speakAnswer}
            title="Read AI answers aloud"
          >
            {speakAnswer ? '🔊 Voice On' : '🔇 Voice Off'}
          </button>
          <span className="badge badge-accent">Grounded AI</span>
        </div>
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
          placeholder={
            listening ? 'Listening… speak your question' : 'Ask about score, batters, bowlers, extras…'
          }
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        {voiceSupported && (
          <button
            type="button"
            className={`btn btn-sm mic-btn ${listening ? 'listening' : ''}`}
            onClick={handleToggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
            aria-pressed={listening}
            title={listening ? 'Stop listening' : 'Ask by voice'}
          >
            {listening ? '⏹' : '🎤'}
          </button>
        )}
        <button
          type="submit"
          className="btn btn-accent btn-sm"
          disabled={asking}
        >
          {asking ? '…' : 'Ask'}
        </button>
      </form>

      {listening && (
        <div className="listening-hint" role="status" aria-live="polite">
          <span className="mic-pulse" /> Listening… pause briefly when finished.
        </div>
      )}

      {error && (
        <div className="alert alert-error" style={{ marginTop: 10, marginBottom: 0 }} role="alert">
          {error}
        </div>
      )}

      {answer && (
        <div className="alert alert-info" style={{ marginTop: 10, marginBottom: 0 }}>
          <div style={{ marginBottom: 4 }}>{answer.answer}</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 11, opacity: 0.85 }}>
            <span>
              Source: {answer.source === 'deterministic' ? 'Verified match stats' : 'Grounded LLM'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '2px 8px', fontSize: 11 }}
              onClick={() => readAloud(answer.answer)}
              aria-label="Read answer aloud"
            >
              🔊 Speak
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { ChatMessage, User } from '../types'

interface FanChatPanelProps {
  matchId: string
  messages: ChatMessage[]
  user: User | null
  token: string | null
  onRequireAuth: () => void
  onMessageSent: (message: ChatMessage) => void
}

export function FanChatPanel({
  matchId,
  messages,
  user,
  token,
  onRequireAuth,
  onMessageSent,
}: FanChatPanelProps) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  const handleSend = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !token) {
      onRequireAuth()
      return
    }

    const trimmed = text.trim()
    if (!trimmed) return

    setError(null)
    setSending(true)
    try {
      const { message } = await api.sendChat(matchId, token, trimmed)
      onMessageSent(message)
      setText('')
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setError(`Blocked by moderation (422): ${err.message}`)
        } else if (err.status === 429) {
          setError(`Slow down (429): ${err.message}`)
        } else {
          setError(err.message)
        }
      } else {
        setError('Could not send message.')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="card" aria-label="Live fan chat">
      <div className="card-header">
        <h3 className="card-title">Fan Chat</h3>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          AI moderated · 5 msgs / 10s
        </span>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="chat-log">
        {messages.length === 0 ? (
          <div className="empty-state" style={{ padding: '16px 8px' }}>
            Start the banter — drop a message below!
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="chat-msg">
              <div className="chat-msg-head">
                <span className="chat-author">
                  {msg.userName}
                  {msg.userRole === 'admin' ? ' · ADMIN' : ''}
                </span>
                <span>
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <div style={{ fontSize: 13 }}>{msg.text}</div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <form className="chat-form" onSubmit={handleSend}>
        <label htmlFor="chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="chat-input"
          className="input"
          type="text"
          maxLength={500}
          placeholder={user ? 'Cheer your team…' : 'Sign in to chat…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={sending}
        >
          {sending ? '…' : 'Send'}
        </button>
      </form>
    </section>
  )
}

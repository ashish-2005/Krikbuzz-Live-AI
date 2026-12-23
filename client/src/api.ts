import type {
  AskResponse,
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  Match,
  Prediction,
  PredictionBucket,
  User,
} from './types'

const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim()
export const API_BASE_URL = (rawApiUrl || 'http://localhost:5000').replace(/\/+$/, '')

const rawWsUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim()
export const WS_BASE_URL = (
  rawWsUrl || API_BASE_URL.replace(/^http/, 'ws')
).replace(/\/+$/, '')

export class ApiError extends Error {
  status: number
  details?: unknown

  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

const request = async <T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> => {
  const { token, headers, ...rest } = options

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  })

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>

  if (!res.ok) {
    const message =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : `Request failed (${res.status})`
    throw new ApiError(res.status, message, data.details)
  }

  return data as T
}

export const api = {
  signup: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: (token: string) =>
    request<{ user: User }>('/api/auth/me', { token }),

  getMatch: (matchId: string) =>
    request<{ match: Match }>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBalls: (matchId: string, since = 0, limit = 50) =>
    request<{ balls: BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`,
    ),

  simulateBall: (matchId: string, token: string) =>
    request<{ ball: BallEvent }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', token },
    ),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    ),

  getMyPredictions: (matchId: string, token: string) =>
    request<{ predictions: Prediction[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { token },
    ),

  submitPrediction: (
    matchId: string,
    token: string,
    payload: { innings: 1 | 2; over: number; bucket: PredictionBucket },
  ) =>
    request<{ prediction: Prediction }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        token,
        body: JSON.stringify(payload),
      },
    ),

  getChat: (matchId: string, limit = 50) =>
    request<{ messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`,
    ),

  sendChat: (matchId: string, token: string, text: string) =>
    request<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ text }),
      },
    ),

  askMatch: (matchId: string, question: string, token?: string | null) =>
    request<AskResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ question }),
      },
    ),
}

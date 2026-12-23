export type UserRole = 'fan' | 'admin'
export type PredictionBucket = '0-5' | '6-10' | '11+'

export interface User {
  id: string
  name: string
  email: string
  role: UserRole
}

export interface TeamInfo {
  name: string
  shortName: string
  color: string
}

export interface ScoreSnapshot {
  battingTeam: 'home' | 'away'
  bowlingTeam: 'home' | 'away'
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  target: number | null
  currentOver: number
  ballInOver: number
}

export interface InningsSummary {
  innings: 1 | 2
  battingTeam: 'home' | 'away'
  runs: number
  wickets: number
  overs: string
  summary: string
  highlights: string[]
  generatedAt: string
}

export interface BatterStat {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  isOut: boolean
  dismissal: string | null
}

export interface BowlerStat {
  name: string
  legalBalls: number
  overs: string
  runsConceded: number
  wickets: number
  wides: number
  noBalls: number
  economy: number
}

export interface InningsStats {
  innings: 1 | 2
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  extras: {
    wides: number
    noBalls: number
    byes: number
    legByes: number
    total: number
  }
  batters: BatterStat[]
  bowlers: BowlerStat[]
  recentBalls: string[]
}

export interface MatchStats {
  matchId: string
  cycle: number
  currentInnings: 1 | 2
  innings: InningsStats[]
}

export interface Match {
  matchId: string
  title: string
  venue: string
  format: string
  oversLimit: number
  teams: {
    home: TeamInfo
    away: TeamInfo
  }
  status: 'upcoming' | 'live' | 'completed'
  cycle: number
  currentInnings: 1 | 2
  lastSeq: number
  score: ScoreSnapshot
  inningsSummaries: InningsSummary[]
  resultText: string | null
  stats?: MatchStats
}

export interface BallEvent {
  type: 'ball'
  matchId: string
  cycle: number
  seq: number
  innings: 1 | 2
  over: number
  ballInOver: number
  legalBallsAfter: number
  isLegal: boolean
  extrasType: 'none' | 'wide' | 'noball' | 'bye' | 'legbye'
  runsBat: number
  runsExtra: number
  runsTotal: number
  isWicket: boolean
  wicketType: string | null
  batter: string
  nonStriker: string
  bowler: string
  dismissedPlayer: string | null
  scoreAfter: {
    runs: number
    wickets: number
    legalBalls: number
    overs: string
    runRate: number
  }
  commentary: string
  aiCommentary: string | null
  eventTimestamp: string
}

export interface Prediction {
  _id: string
  matchId: string
  innings: 1 | 2
  over: number
  bucket: PredictionBucket
  status: 'pending' | 'scored'
  actualRuns: number | null
  actualBucket: PredictionBucket | null
  pointsAwarded: number
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  name: string
  points: number
  exactHits: number
  adjacentHits: number
  totalPredictions: number
}

export interface ChatMessage {
  id: string
  matchId: string
  userId: string
  userName: string
  userRole: UserRole
  text: string
  createdAt: string
}

export interface AskResponse {
  answer: string
  grounded: boolean
  source: 'deterministic' | 'llm'
}

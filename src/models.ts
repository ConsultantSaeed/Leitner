export type EntityId = string
export type ISO8601DateString = string

export type LeitnerBox = 1 | 2 | 3 | 4 | 5

export interface Deck {
  id: EntityId
  name: string
  createdAt: ISO8601DateString
}

export interface Flashcard {
  id: EntityId
  deckId: EntityId
  question: string
  answer: string
  box: LeitnerBox
  nextReviewAt: ISO8601DateString
  createdAt: ISO8601DateString
  sourceGroupId?: EntityId
  archived?: boolean
}

export interface ClozePlaceholderOccurrence {
  id: EntityId
  value: string
  cardId: EntityId
}

export interface ClozeSource {
  sourceGroupId: EntityId
  deckId: EntityId
  text: string
  placeholders: ClozePlaceholderOccurrence[]
}

export type StudySessionMode = 'normal' | 'timed'
export type StudySessionStatus = 'in-progress' | 'finished'
export type StudyAnswerResult = 'correct' | 'incorrect' | 'timedOut'

export interface StudyAnswer {
  cardId: EntityId
  result: StudyAnswerResult
  answeredAt: ISO8601DateString
  boxChanged?: boolean
}

export interface StudySession {
  id: EntityId
  deckId: EntityId
  mode: StudySessionMode
  cardIds: EntityId[]
  currentIndex: number
  answers: StudyAnswer[]
  status: StudySessionStatus
  startedAt: ISO8601DateString
  completedAt?: ISO8601DateString
}

export interface Settings {
  testMode: boolean
  testIntervalMinutes: number
}

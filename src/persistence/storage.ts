import type {
  ClozeSource,
  Deck,
  Flashcard,
  LeitnerBox,
  Settings,
  StudyAnswer,
  StudyAnswerResult,
  StudySession,
  StudySessionMode,
  StudySessionStatus,
} from '../models'

export const APP_STATE_STORAGE_KEY = 'leitner.appState'
export const APP_STATE_SCHEMA_VERSION = 1

export interface PersistedAppState {
  decks: Deck[]
  flashcards: Flashcard[]
  studySessions: StudySession[]
  clozeSources: ClozeSource[]
  settings: Settings
}

type PersistedAppStateInput = Omit<PersistedAppState, 'clozeSources'> & {
  clozeSources?: ClozeSource[]
}

export interface StorageAdapter {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export type LoadAppStateResult =
  | {
      ok: true
      state: PersistedAppState
      source: 'storage' | 'default'
      reason?: 'missing' | 'empty' | 'invalid-json' | 'invalid-state' | 'unsupported-version'
    }
  | {
      ok: false
      error: 'storage-unavailable'
    }

export type SaveAppStateResult =
  | { ok: true }
  | {
      ok: false
      error: 'invalid-state' | 'serialization-failed' | 'storage-unavailable'
    }

interface PersistedEnvelope {
  schemaVersion: number
  data: PersistedAppState
}

const SESSION_MODES: readonly StudySessionMode[] = ['normal', 'timed']
const SESSION_STATUSES: readonly StudySessionStatus[] = [
  'in-progress',
  'finished',
]
const ANSWER_RESULTS: readonly StudyAnswerResult[] = [
  'correct',
  'incorrect',
  'timedOut',
]

export function createDefaultAppState(): PersistedAppState {
  return {
    decks: [],
    flashcards: [],
    studySessions: [],
    clozeSources: [],
    settings: {
      testMode: false,
      testIntervalMinutes: 1,
    },
  }
}

export const browserStorageAdapter: StorageAdapter = {
  getItem(key) {
    return globalThis.localStorage.getItem(key)
  },
  setItem(key, value) {
    globalThis.localStorage.setItem(key, value)
  },
}

export function loadAppState(
  storage: StorageAdapter = browserStorageAdapter,
): LoadAppStateResult {
  let serialized: string | null

  try {
    serialized = storage.getItem(APP_STATE_STORAGE_KEY)
  } catch {
    return { ok: false, error: 'storage-unavailable' }
  }

  if (serialized === null) {
    return {
      ok: true,
      state: createDefaultAppState(),
      source: 'default',
      reason: 'missing',
    }
  }

  if (serialized.trim() === '') {
    return {
      ok: true,
      state: createDefaultAppState(),
      source: 'default',
      reason: 'empty',
    }
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(serialized)
  } catch {
    return {
      ok: true,
      state: createDefaultAppState(),
      source: 'default',
      reason: 'invalid-json',
    }
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.schemaVersion !== 'number' ||
    !Number.isInteger(parsed.schemaVersion) ||
    parsed.schemaVersion < 1 ||
    !isRecord(parsed.data)
  ) {
    return {
      ok: true,
      state: createDefaultAppState(),
      source: 'default',
      reason: 'invalid-state',
    }
  }

  if (parsed.schemaVersion !== APP_STATE_SCHEMA_VERSION) {
    return {
      ok: true,
      state: createDefaultAppState(),
      source: 'default',
      reason: 'unsupported-version',
    }
  }

  if (!isPersistedAppState(parsed.data)) {
    return {
      ok: true,
      state: createDefaultAppState(),
      source: 'default',
      reason: 'invalid-state',
    }
  }

  return {
    ok: true,
    state: normalizePersistedAppState(parsed.data),
    source: 'storage',
  }
}

export function saveAppState(
  state: PersistedAppState,
  storage: StorageAdapter = browserStorageAdapter,
): SaveAppStateResult {
  if (!isPersistedAppState(state)) {
    return { ok: false, error: 'invalid-state' }
  }

  let serialized: string

  try {
    const envelope: PersistedEnvelope = {
      schemaVersion: APP_STATE_SCHEMA_VERSION,
      data: normalizePersistedAppState(state),
    }
    serialized = JSON.stringify(envelope)
  } catch {
    return { ok: false, error: 'serialization-failed' }
  }

  try {
    storage.setItem(APP_STATE_STORAGE_KEY, serialized)
  } catch {
    return { ok: false, error: 'storage-unavailable' }
  }

  return { ok: true }
}

function isPersistedAppState(value: unknown): value is PersistedAppStateInput {
  if (
    !isRecord(value) ||
    !Array.isArray(value.decks) ||
    !Array.isArray(value.flashcards) ||
    !Array.isArray(value.studySessions) ||
    (value.clozeSources !== undefined &&
      (!Array.isArray(value.clozeSources) ||
        !value.clozeSources.every(isClozeSource))) ||
    !isSettings(value.settings) ||
    !value.decks.every(isDeck) ||
    !value.flashcards.every(isFlashcard) ||
    !value.studySessions.every(isStudySession)
  ) {
    return false
  }

  const deckIds = new Set(value.decks.map((deck) => deck.id))
  const flashcardsById = new Map(
    value.flashcards.map((card) => [card.id, card]),
  )
  const sessionIds = new Set(value.studySessions.map((session) => session.id))
  const clozeSources = value.clozeSources ?? []
  const clozeSourceIds = new Set(
    clozeSources.map((source) => source.sourceGroupId),
  )

  if (
    deckIds.size !== value.decks.length ||
    flashcardsById.size !== value.flashcards.length ||
    sessionIds.size !== value.studySessions.length ||
    clozeSourceIds.size !== clozeSources.length ||
    value.flashcards.some((card) => !deckIds.has(card.deckId))
  ) {
    return false
  }

  return value.studySessions.every((session) => {
    if (!deckIds.has(session.deckId)) {
      return false
    }

    return (
      session.cardIds.every((cardId) => {
        const card = flashcardsById.get(cardId)
        return card !== undefined && card.deckId === session.deckId
      }) &&
      session.answers.every((answer) => session.cardIds.includes(answer.cardId))
    )
  }) && clozeSources.every((source) => {
    if (!deckIds.has(source.deckId)) return false

    const occurrenceIds = new Set(
      source.placeholders.map((placeholder) => placeholder.id),
    )
    const occurrenceCardIds = new Set(
      source.placeholders.map((placeholder) => placeholder.cardId),
    )

    return (
      occurrenceIds.size === source.placeholders.length &&
      occurrenceCardIds.size === source.placeholders.length &&
      source.placeholders.every((placeholder) => {
        const card = flashcardsById.get(placeholder.cardId)
        return (
          card !== undefined &&
          !card.archived &&
          card.deckId === source.deckId &&
          card.sourceGroupId === source.sourceGroupId &&
          card.answer === placeholder.value
        )
      })
    )
  })
}

function normalizePersistedAppState(
  state: PersistedAppStateInput,
): PersistedAppState {
  return {
    decks: state.decks.map(({ id, name, createdAt }) => ({
      id,
      name,
      createdAt,
    })),
    flashcards: state.flashcards.map(
      ({
        id,
        deckId,
        question,
        answer,
        box,
        nextReviewAt,
        createdAt,
        sourceGroupId,
        archived,
      }) => ({
        id,
        deckId,
        question,
        answer,
        box,
        nextReviewAt,
        createdAt,
        ...(sourceGroupId === undefined ? {} : { sourceGroupId }),
        ...(archived === undefined ? {} : { archived }),
      }),
    ),
    studySessions: state.studySessions.map(
      ({
        id,
        deckId,
        mode,
        cardIds,
        currentIndex,
        answers,
        status,
        startedAt,
        completedAt,
      }) => ({
        id,
        deckId,
        mode,
        cardIds: [...cardIds],
        currentIndex,
        answers: answers.map(({ cardId, result, answeredAt, boxChanged }) => ({
          cardId,
          result,
          answeredAt,
          ...(boxChanged === undefined ? {} : { boxChanged }),
        })),
        status,
        startedAt,
        ...(completedAt === undefined ? {} : { completedAt }),
      }),
    ),
    clozeSources: (state.clozeSources ?? []).map(
      ({ sourceGroupId, deckId, text, placeholders }) => ({
        sourceGroupId,
        deckId,
        text,
        placeholders: placeholders.map(({ id, value, cardId }) => ({
          id,
          value,
          cardId,
        })),
      }),
    ),
    settings: {
      testMode: state.settings.testMode,
      testIntervalMinutes: state.settings.testIntervalMinutes,
    },
  }
}

function isDeck(value: unknown): value is Deck {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.name) &&
    isISO8601DateString(value.createdAt)
  )
}

function isFlashcard(value: unknown): value is Flashcard {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.deckId) &&
    isNonEmptyString(value.question) &&
    isNonEmptyString(value.answer) &&
    isLeitnerBox(value.box) &&
    isISO8601DateString(value.nextReviewAt) &&
    isISO8601DateString(value.createdAt) &&
    (value.sourceGroupId === undefined ||
      isNonEmptyString(value.sourceGroupId)) &&
    (value.archived === undefined || typeof value.archived === 'boolean')
  )
}

function isStudySession(value: unknown): value is StudySession {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.deckId) ||
    !isStudySessionMode(value.mode) ||
    !Array.isArray(value.cardIds) ||
    !value.cardIds.every(isNonEmptyString) ||
    !Number.isInteger(value.currentIndex) ||
    typeof value.currentIndex !== 'number' ||
    value.currentIndex < 0 ||
    value.currentIndex > value.cardIds.length ||
    !Array.isArray(value.answers) ||
    !value.answers.every(isStudyAnswer) ||
    !isStudySessionStatus(value.status) ||
    !isISO8601DateString(value.startedAt) ||
    (value.completedAt !== undefined &&
      !isISO8601DateString(value.completedAt))
  ) {
    return false
  }

  return (
    new Set(value.cardIds).size === value.cardIds.length &&
    new Set(value.answers.map((answer) => answer.cardId)).size ===
      value.answers.length
  )
}

function isStudyAnswer(value: unknown): value is StudyAnswer {
  return (
    isRecord(value) &&
    isNonEmptyString(value.cardId) &&
    isStudyAnswerResult(value.result) &&
    isISO8601DateString(value.answeredAt) &&
    (value.boxChanged === undefined || typeof value.boxChanged === 'boolean')
  )
}

function isClozeSource(value: unknown): value is ClozeSource {
  return (
    isRecord(value) &&
    isNonEmptyString(value.sourceGroupId) &&
    isNonEmptyString(value.deckId) &&
    isNonEmptyString(value.text) &&
    Array.isArray(value.placeholders) &&
    value.placeholders.length > 0 &&
    value.placeholders.every(
      (placeholder) =>
        isRecord(placeholder) &&
        isNonEmptyString(placeholder.id) &&
        isNonEmptyString(placeholder.value) &&
        isNonEmptyString(placeholder.cardId),
    )
  )
}

function isSettings(value: unknown): value is Settings {
  return (
    isRecord(value) &&
    typeof value.testMode === 'boolean' &&
    typeof value.testIntervalMinutes === 'number' &&
    Number.isFinite(value.testIntervalMinutes) &&
    value.testIntervalMinutes > 0
  )
}

function isLeitnerBox(value: unknown): value is LeitnerBox {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

function isStudySessionMode(value: unknown): value is StudySessionMode {
  return value === SESSION_MODES[0] || value === SESSION_MODES[1]
}

function isStudySessionStatus(value: unknown): value is StudySessionStatus {
  return value === SESSION_STATUSES[0] || value === SESSION_STATUSES[1]
}

function isStudyAnswerResult(value: unknown): value is StudyAnswerResult {
  return (
    value === ANSWER_RESULTS[0] ||
    value === ANSWER_RESULTS[1] ||
    value === ANSWER_RESULTS[2]
  )
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isISO8601DateString(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    return false
  }

  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

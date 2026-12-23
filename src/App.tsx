import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import {
  getDueCards,
  reviewFlashcard,
} from './domain/leitner'
import type {
  ClozePlaceholderOccurrence,
  ClozeSource,
  Flashcard,
  StudyAnswerResult,
  StudySession,
  StudySessionMode,
} from './models'
import {
  createDefaultAppState,
  APP_STATE_SCHEMA_VERSION,
  loadAppState,
  saveAppState,
  type PersistedAppState,
} from './persistence/storage'
import './App.css'

type AppView = 'deck' | 'all'
type CardFilter = 'all' | 'due' | 'not-due'
type CardCreationMode = 'single' | 'cloze'

interface ClozePlaceholder {
  start: number
  end: number
  value: string
}

type ClozeParseResult =
  | { ok: true; placeholders: ClozePlaceholder[] }
  | { ok: false; error: string }

const TIMED_CARD_SECONDS = 15

const CARD_FILTER_OPTIONS: { value: CardFilter; label: string }[] = [
  { value: 'all', label: 'All cards' },
  { value: 'due', label: 'Due' },
  { value: 'not-due', label: 'Not due' },
]

function parseClozeInput(
  input: string,
  requirePlaceholder = true,
): ClozeParseResult {
  const placeholders: ClozePlaceholder[] = []
  let cursor = 0

  while (cursor < input.length) {
    const start = input.indexOf('[[', cursor)
    const unmatchedClose = input.indexOf(']]', cursor)
    if (unmatchedClose !== -1 && (start === -1 || unmatchedClose < start)) {
      return { ok: false, error: 'Found a closing ]] without an opening [[.' }
    }
    if (start === -1) break

    const endMarker = input.indexOf(']]', start + 2)
    const nestedStart = input.indexOf('[[', start + 2)
    if (endMarker === -1) {
      return { ok: false, error: 'A cloze placeholder is missing its closing ]].' }
    }
    if (nestedStart !== -1 && nestedStart < endMarker) {
      return { ok: false, error: 'Cloze placeholders cannot be nested.' }
    }

    const value = input.slice(start + 2, endMarker).trim()
    if (!value) {
      return { ok: false, error: 'Cloze placeholders cannot be empty.' }
    }

    placeholders.push({ start, end: endMarker + 2, value })
    cursor = endMarker + 2
  }

  if (requirePlaceholder && placeholders.length === 0) {
    return {
      ok: false,
      error: 'Add at least one placeholder in [[double brackets]].',
    }
  }

  return { ok: true, placeholders }
}

function makeClozeQuestion(
  input: string,
  placeholders: ClozePlaceholder[],
  hiddenIndex: number,
): string {
  let question = ''
  let cursor = 0

  placeholders.forEach((placeholder, index) => {
    question += input.slice(cursor, placeholder.start)
    question += index === hiddenIndex ? '_____' : placeholder.value
    cursor = placeholder.end
  })

  return question + input.slice(cursor)
}

function getSessionDurationMs(session: StudySession): number | null {
  const endTime =
    session.completedAt ?? session.answers[session.answers.length - 1]?.answeredAt
  if (!endTime) return null
  return Math.max(0, Date.parse(endTime) - Date.parse(session.startedAt))
}

function getLatestFinishedSessionId(sessions: StudySession[]): string | null {
  let latestId: string | null = null
  let latestTimestamp = -Infinity

  for (const session of sessions) {
    if (session.status !== 'finished') continue
    const timestamp = Date.parse(
      session.completedAt ??
        session.answers[session.answers.length - 1]?.answeredAt ??
        session.startedAt,
    )
    if (timestamp > latestTimestamp) {
      latestId = session.id
      latestTimestamp = timestamp
    }
  }

  return latestId
}

function getSessionStatistics(session: StudySession) {
  const correct = session.answers.filter(
    (answer) => answer.result === 'correct',
  ).length
  const incorrect = session.answers.length - correct
  const boxChangesKnown = session.answers.every(
    (answer) => typeof answer.boxChanged === 'boolean',
  )

  return {
    correct,
    incorrect,
    timedOut: session.answers.filter((answer) => answer.result === 'timedOut')
      .length,
    successPercentage:
      session.answers.length === 0
        ? 0
        : Math.round((correct / session.answers.length) * 100),
    boxChanges: boxChangesKnown
      ? session.answers.filter((answer) => answer.boxChanged).length
      : null,
    durationMs: getSessionDurationMs(session),
  }
}

function formatDuration(durationMs: number | null): string {
  if (durationMs === null) return 'Not recorded'
  const totalSeconds = Math.floor(durationMs / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${seconds}s`
}

function App() {
  const [initialLoad] = useState(() => loadAppState())
  const [data, setData] = useState<PersistedAppState>(() =>
    initialLoad.ok ? initialLoad.state : createDefaultAppState(),
  )
  const [storageError, setStorageError] = useState<string | null>(() => {
    if (!initialLoad.ok) {
      return 'Browser storage is unavailable. Changes may not be saved.'
    }
    if (initialLoad.source === 'default' && initialLoad.reason !== 'missing') {
      return 'Saved data could not be used, so a fresh state was loaded.'
    }
    return null
  })
  const [selectedDeckId, setSelectedDeckId] = useState(() => {
    if (!initialLoad.ok) return ''
    const activeSession = initialLoad.state.studySessions.find(
      (session) => session.status === 'in-progress',
    )
    return (
      activeSession?.deckId ??
      initialLoad.state.decks[0]?.id ??
      ''
    )
  })
  const [notice, setNotice] = useState('')
  const [noticeKind, setNoticeKind] = useState<'success' | 'error'>('success')
  const [view, setView] = useState<AppView>('deck')
  const [searchText, setSearchText] = useState('')
  const [cardFilter, setCardFilter] = useState<CardFilter>('all')
  const [newDeckName, setNewDeckName] = useState('')
  const [showCardForm, setShowCardForm] = useState(false)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [editingClozeSourceId, setEditingClozeSourceId] = useState<string | null>(
    null,
  )
  const [resultSessionId, setResultSessionId] = useState(() =>
    initialLoad.ok
      ? getLatestFinishedSessionId(initialLoad.state.studySessions)
      : null,
  )
  const [cardCreationMode, setCardCreationMode] =
    useState<CardCreationMode>('single')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [clozeText, setClozeText] = useState('')
  const [answerRevealed, setAnswerRevealed] = useState(false)
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null)
  const timerDeadlineRef = useRef<{ key: string; deadline: number } | null>(null)
  const submittedCardRef = useRef<string | null>(null)
  const submitStudyAnswerRef = useRef<(result: StudyAnswerResult) => void>(
    () => {},
  )
  const importInputRef = useRef<HTMLInputElement>(null)

  const selectedDeck = data.decks.find((deck) => deck.id === selectedDeckId)
  const activeSession = data.studySessions.find(
    (session) => session.status === 'in-progress',
  )
  const activeCard = activeSession
    ? data.flashcards.find(
        (card) => card.id === activeSession.cardIds[activeSession.currentIndex],
      )
    : undefined
  const activeSessionId = activeSession?.id
  const activeSessionMode = activeSession?.mode
  const activeSessionIndex = activeSession?.currentIndex
  const activeCardId = activeCard?.id
  const deckCards = selectedDeck
    ? data.flashcards.filter(
        (card) => card.deckId === selectedDeck.id && !card.archived,
      )
    : []
  const dueCards = getDueCards(deckCards, new Date())
  const activeCards = data.flashcards.filter((card) => !card.archived)
  const dueCardIds = new Set(
    getDueCards(activeCards, new Date()).map((card) => card.id),
  )
  const normalizedSearch = searchText.trim().toLowerCase()
  const visibleCards = (view === 'all' ? activeCards : deckCards).filter(
    (card) => {
      const matchesSearch =
        view !== 'all' ||
        normalizedSearch.length === 0 ||
        card.question.toLowerCase().includes(normalizedSearch) ||
        card.answer.toLowerCase().includes(normalizedSearch)
      const isDue = dueCardIds.has(card.id)
      const matchesFilter =
        view !== 'all' ||
        cardFilter === 'all' ||
        (cardFilter === 'due' && isDue) ||
        (cardFilter === 'not-due' && !isDue)

      return matchesSearch && matchesFilter
    },
  )
  const resultSession = resultSessionId
    ? data.studySessions.find(
        (session) =>
          session.id === resultSessionId && session.status === 'finished',
      )
    : undefined
  const resultStatistics = resultSession
    ? getSessionStatistics(resultSession)
    : undefined
  const flashcardItems = visibleCards.map((card) => {
    const isDue = dueCardIds.has(card.id)
    const ownerDeck = data.decks.find((deck) => deck.id === card.deckId)
    const clozeSource = card.sourceGroupId
      ? data.clozeSources.find(
          (source) => source.sourceGroupId === card.sourceGroupId,
        )
      : undefined
    return (
      <article className="panel flashcard-item" key={card.id}>
        <div className="flashcard-content">
          {view === 'all' && ownerDeck && (
            <p className="flashcard-deck-name">{ownerDeck.name}</p>
          )}
          <div className="flashcard-meta">
            <span className="box-pill">BOX {card.box}</span>
            <span className={isDue ? 'review-status due-status' : 'review-status'}>
              {isDue
                ? 'Due now'
                : `Next review ${new Date(card.nextReviewAt).toLocaleDateString()}`}
            </span>
          </div>
          <h3>{card.question}</h3>
          <p>{card.answer}</p>
        </div>
        <div className="flashcard-actions">
          {clozeSource && (
            <button type="button" onClick={() => editClozeSource(clozeSource)}>
              Edit source
            </button>
          )}
          <button type="button" onClick={() => editCard(card)}>Edit</button>
          <button type="button" onClick={() => deleteCard(card.id)}>Delete</button>
        </div>
      </article>
    )
  })

  const showNotice = useCallback(
    (message: string, kind: 'success' | 'error' = 'success') => {
      setNotice(message)
      setNoticeKind(kind)
    },
    [],
  )

  const commitData = useCallback((nextData: PersistedAppState) => {
    setData(nextData)
    const result = saveAppState(nextData)
    setStorageError(
      result.ok
        ? null
        : result.error === 'storage-unavailable'
          ? 'Could not access browser storage. Changes are only in memory.'
          : 'Could not save changes. Please check the application state.',
    )
  }, [])

  function createDeck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newDeckName.trim()
    if (!name) return
    if (data.decks.some((deck) => deck.name.toLowerCase() === name.toLowerCase())) {
      showNotice('A deck with that name already exists.', 'error')
      return
    }

    const deck = {
      id: crypto.randomUUID(),
      name,
      createdAt: new Date().toISOString(),
    }
    commitData({ ...data, decks: [...data.decks, deck] })
    setSelectedDeckId(deck.id)
    setNewDeckName('')
    showNotice(`Created “${name}”.`)
  }

  function deleteDeck(deckId: string) {
    const deck = data.decks.find((item) => item.id === deckId)
    if (!deck || !window.confirm(`Delete “${deck.name}” and its cards?`)) return

    const nextDecks = data.decks.filter((item) => item.id !== deckId)
    const nextCards = data.flashcards.filter((card) => card.deckId !== deckId)
    const nextCardIds = new Set(nextCards.map((card) => card.id))
    const nextSessions = data.studySessions.filter(
      (session) =>
        session.deckId !== deckId &&
        session.cardIds.every((cardId) => nextCardIds.has(cardId)),
    )
    commitData({
      ...data,
      decks: nextDecks,
      flashcards: nextCards,
      studySessions: nextSessions,
      clozeSources: data.clozeSources.filter(
        (source) => source.deckId !== deckId,
      ),
    })
    if (selectedDeckId === deckId) setSelectedDeckId(nextDecks[0]?.id ?? '')
    showNotice(`Deleted “${deck.name}”.`)
  }

  function openNewCardForm() {
    setEditingCardId(null)
    setEditingClozeSourceId(null)
    setCardCreationMode('single')
    setQuestion('')
    setAnswer('')
    setClozeText('')
    setShowCardForm(true)
  }

  function editCard(card: Flashcard) {
    setEditingCardId(card.id)
    setEditingClozeSourceId(null)
    setCardCreationMode('single')
    setQuestion(card.question)
    setAnswer(card.answer)
    setShowCardForm(true)
  }

  function editClozeSource(source: ClozeSource) {
    setEditingCardId(null)
    setEditingClozeSourceId(source.sourceGroupId)
    setCardCreationMode('cloze')
    setClozeText(source.text)
    setShowCardForm(true)
  }

  function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleanQuestion = question.trim()
    const cleanAnswer = answer.trim()
    if (
      (editingCardId || cardCreationMode === 'single') &&
      (!cleanQuestion || !cleanAnswer)
    ) {
      return
    }

    if (editingClozeSourceId) {
      const source = data.clozeSources.find(
        (item) => item.sourceGroupId === editingClozeSourceId,
      )
      const parsed = parseClozeInput(clozeText, false)
      if (!source) {
        showNotice('This Cloze source could not be found.', 'error')
        return
      }
      if (!parsed.ok) {
        showNotice(parsed.error, 'error')
        return
      }

      const existingByValue = new Map<string, ClozePlaceholderOccurrence[]>()
      source.placeholders.forEach((placeholder) => {
        const queue = existingByValue.get(placeholder.value) ?? []
        queue.push(placeholder)
        existingByValue.set(placeholder.value, queue)
      })

      const updatedCards = new Map<string, Flashcard>()
      const newCards: Flashcard[] = []
      const nextOccurrences: ClozePlaceholderOccurrence[] = []
      const now = new Date().toISOString()

      for (const [index, placeholder] of parsed.placeholders.entries()) {
        const existingOccurrence = existingByValue
          .get(placeholder.value)
          ?.shift()
        if (existingOccurrence) {
          const existingCard = data.flashcards.find(
            (card) => card.id === existingOccurrence.cardId,
          )
          if (!existingCard) {
            showNotice('A flashcard in this Cloze source is missing.', 'error')
            return
          }
          nextOccurrences.push(existingOccurrence)
          updatedCards.set(existingCard.id, {
            ...existingCard,
            question: makeClozeQuestion(
              clozeText,
              parsed.placeholders,
              index,
            ),
            answer: placeholder.value,
          })
        } else {
          const cardId = crypto.randomUUID()
          nextOccurrences.push({
            id: crypto.randomUUID(),
            value: placeholder.value,
            cardId,
          })
          newCards.push({
            id: cardId,
            deckId: source.deckId,
            question: makeClozeQuestion(
              clozeText,
              parsed.placeholders,
              index,
            ),
            answer: placeholder.value,
            box: 1,
            nextReviewAt: now,
            createdAt: now,
            sourceGroupId: source.sourceGroupId,
          })
        }
      }

      const retainedCardIds = new Set(
        nextOccurrences.map((placeholder) => placeholder.cardId),
      )
      const removedCardIds = new Set(
        source.placeholders
          .filter((placeholder) => !retainedCardIds.has(placeholder.cardId))
          .map((placeholder) => placeholder.cardId),
      )
      const sessionReferencedCardIds = new Set(
        data.studySessions.flatMap((session) => [
          ...session.cardIds,
          ...session.answers.map((answer) => answer.cardId),
        ]),
      )
      const nextCards = data.flashcards.flatMap((card) => {
        const updatedCard = updatedCards.get(card.id)
        if (updatedCard) return [updatedCard]
        if (!removedCardIds.has(card.id)) return [card]
        if (sessionReferencedCardIds.has(card.id)) {
          return [{ ...card, sourceGroupId: undefined, archived: true }]
        }
        return []
      })
      const nextSources =
        nextOccurrences.length === 0
          ? data.clozeSources.filter(
              (item) => item.sourceGroupId !== source.sourceGroupId,
            )
          : data.clozeSources.map((item) =>
              item.sourceGroupId === source.sourceGroupId
                ? { ...source, text: clozeText, placeholders: nextOccurrences }
                : item,
            )

      commitData({
        ...data,
        flashcards: [...nextCards, ...newCards],
        clozeSources: nextSources,
      })
      setShowCardForm(false)
      setEditingClozeSourceId(null)
      setClozeText('')
      showNotice(
        nextOccurrences.length === 0
          ? 'Cloze source removed; no placeholders remain.'
          : 'Cloze source updated.',
      )
      return
    } else if (editingCardId) {
      const currentCard = data.flashcards.find(
        (card) => card.id === editingCardId,
      )
      if (!currentCard) return
      const nextCards = data.flashcards.map((card) =>
        card.id === editingCardId
          ? {
              ...card,
              question: cleanQuestion,
              answer: cleanAnswer,
              sourceGroupId: undefined,
            }
          : card,
      )
      const nextSources = currentCard.sourceGroupId
        ? data.clozeSources
            .map((source) =>
              source.sourceGroupId === currentCard.sourceGroupId
                ? {
                    ...source,
                    placeholders: source.placeholders.filter(
                      (placeholder) => placeholder.cardId !== currentCard.id,
                    ),
                  }
                : source,
            )
            .filter((source) => source.placeholders.length > 0)
        : data.clozeSources
      commitData({
        ...data,
        flashcards: nextCards,
        clozeSources: nextSources,
      })
      showNotice(
        currentCard.sourceGroupId
          ? 'Flashcard updated and separated from its Cloze source.'
          : 'Flashcard updated.',
      )
    } else {
      if (!selectedDeck) return
      const now = new Date().toISOString()
      if (cardCreationMode === 'cloze') {
        const parsed = parseClozeInput(clozeText)
        if (!parsed.ok) {
          showNotice(parsed.error, 'error')
          return
        }

        const sourceGroupId = crypto.randomUUID()
        const occurrences: ClozePlaceholderOccurrence[] = []
        const generatedCards: Flashcard[] = parsed.placeholders.map(
          (placeholder, index) => {
            const cardId = crypto.randomUUID()
            occurrences.push({
              id: crypto.randomUUID(),
              value: placeholder.value,
              cardId,
            })
            return {
              id: cardId,
              deckId: selectedDeck.id,
              question: makeClozeQuestion(
                clozeText,
                parsed.placeholders,
                index,
              ),
              answer: placeholder.value,
              box: 1,
              nextReviewAt: now,
              createdAt: now,
              sourceGroupId,
            }
          },
        )
        commitData({
          ...data,
          flashcards: [...data.flashcards, ...generatedCards],
          clozeSources: [
            ...data.clozeSources,
            {
              sourceGroupId,
              deckId: selectedDeck.id,
              text: clozeText,
              placeholders: occurrences,
            },
          ],
        })
        showNotice(`Created ${generatedCards.length} Cloze flashcards.`)
        setShowCardForm(false)
        setEditingCardId(null)
        setEditingClozeSourceId(null)
        setClozeText('')
        return
      }

      const card: Flashcard = {
        id: crypto.randomUUID(),
        deckId: selectedDeck.id,
        question: cleanQuestion,
        answer: cleanAnswer,
        box: 1,
        nextReviewAt: now,
        createdAt: now,
      }
      commitData({ ...data, flashcards: [...data.flashcards, card] })
      showNotice('Flashcard created and ready to study.')
    }

    setShowCardForm(false)
    setEditingCardId(null)
    setQuestion('')
    setAnswer('')
    setClozeText('')
  }

  function deleteCard(cardId: string) {
    const card = data.flashcards.find((item) => item.id === cardId)
    if (!card || !window.confirm('Delete this flashcard?')) return
    commitData({
      ...data,
      flashcards: data.flashcards.filter((item) => item.id !== cardId),
      clozeSources: data.clozeSources
        .map((source) => ({
          ...source,
          placeholders: source.placeholders.filter(
            (placeholder) => placeholder.cardId !== cardId,
          ),
        }))
        .filter((source) => source.placeholders.length > 0),
      studySessions: data.studySessions.filter(
        (session) => !session.cardIds.includes(cardId),
      ),
    })
    showNotice('Flashcard deleted.')
  }

  function startOrResumeStudy(mode: StudySessionMode = 'normal') {
    if (activeSession) {
      setSelectedDeckId(activeSession.deckId)
      setResultSessionId(null)
      showNotice('Resumed your unfinished study session.')
      return
    }
    if (!selectedDeck || dueCards.length === 0) {
      showNotice('No cards are due for this deck right now.')
      return
    }

    const now = new Date().toISOString()
    commitData({
      ...data,
      studySessions: [
        ...data.studySessions,
        {
          id: crypto.randomUUID(),
          deckId: selectedDeck.id,
          mode,
          cardIds: dueCards.map((card) => card.id),
          currentIndex: 0,
          answers: [],
          status: 'in-progress',
          startedAt: now,
        },
      ],
    })
    setResultSessionId(null)
    setAnswerRevealed(false)
    setNotice('')
  }

  const submitStudyAnswer = useCallback(
    (result: StudyAnswerResult) => {
      if (!activeSession || !activeCard) return
      const submissionKey = `${activeSession.id}:${activeSession.currentIndex}:${activeCard.id}`
      if (submittedCardRef.current === submissionKey) return
      submittedCardRef.current = submissionKey

      const now = new Date()
      const nextIndex = activeSession.currentIndex + 1
      const reviewedCard = reviewFlashcard(
        activeCard,
        result,
        data.settings,
        now,
      )
      const isFinished = nextIndex >= activeSession.cardIds.length
      const updatedSession: StudySession = {
        ...activeSession,
        currentIndex: nextIndex,
        answers: [
          ...activeSession.answers,
          {
            cardId: activeCard.id,
            result,
            answeredAt: now.toISOString(),
            boxChanged: reviewedCard.box !== activeCard.box,
          },
        ],
        status: isFinished ? 'finished' : 'in-progress',
        ...(isFinished ? { completedAt: now.toISOString() } : {}),
      }
      commitData({
        ...data,
        flashcards: data.flashcards.map((card) =>
          card.id === activeCard.id
            ? reviewedCard
            : card,
        ),
        studySessions: data.studySessions.map((session) =>
          session.id === activeSession.id ? updatedSession : session,
        ),
      })
      setAnswerRevealed(false)
      if (updatedSession.status === 'finished') {
        setResultSessionId(updatedSession.id)
        showNotice('Study session complete. Great work!')
      }
    },
    [activeCard, activeSession, data],
  )

  function finishStudySession() {
    if (!activeSession) return
    if (activeCard) {
      submittedCardRef.current = `${activeSession.id}:${activeSession.currentIndex}:${activeCard.id}`
    }
    const updatedSession: StudySession = {
      ...activeSession,
      status: 'finished',
      completedAt: new Date().toISOString(),
    }
    commitData({
      ...data,
      studySessions: data.studySessions.map((session) =>
        session.id === activeSession.id ? updatedSession : session,
      ),
    })
    setResultSessionId(updatedSession.id)
    setAnswerRevealed(false)
    showNotice('Study session finished. Unanswered cards were left unchanged.')
  }

  useEffect(() => {
    submitStudyAnswerRef.current = submitStudyAnswer
  }, [submitStudyAnswer])

  useEffect(() => {
    if (
      !activeSessionId ||
      activeSessionMode !== 'timed' ||
      activeSessionIndex === undefined ||
      !activeCardId
    ) {
      timerDeadlineRef.current = null
      setRemainingSeconds(null)
      return
    }

    const key = `${activeSessionId}:${activeSessionIndex}:${activeCardId}`
    const timer = {
      key,
      deadline: Date.now() + TIMED_CARD_SECONDS * 1000,
    }
    timerDeadlineRef.current = timer
    setRemainingSeconds(TIMED_CARD_SECONDS)

    function updateTimer() {
      if (timerDeadlineRef.current?.key !== key) return
      const seconds = Math.max(
        0,
        Math.ceil((timer.deadline - Date.now()) / 1000),
      )
      setRemainingSeconds(seconds)
      if (seconds === 0) submitStudyAnswerRef.current('timedOut')
    }

    const intervalId = window.setInterval(updateTimer, 200)
    document.addEventListener('visibilitychange', updateTimer)
    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', updateTimer)
      if (timerDeadlineRef.current?.key === key) {
        timerDeadlineRef.current = null
      }
    }
  }, [
    activeCardId,
    activeSessionId,
    activeSessionIndex,
    activeSessionMode,
  ])

  function exportAppData() {
    try {
      const contents = JSON.stringify(
        { schemaVersion: APP_STATE_SCHEMA_VERSION, data },
        null,
        2,
      )
      const url = URL.createObjectURL(
        new Blob([contents], { type: 'application/json' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = `leitner-backup-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      showNotice('Application data exported.')
    } catch {
      showNotice('Could not export application data.', 'error')
    }
  }

  async function importAppData(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    let contents: string
    try {
      contents = await file.text()
    } catch {
      showNotice('Could not read the selected file.', 'error')
      return
    }

    const validation = loadAppState({
      getItem: () => contents,
      setItem: () => {},
    })
    if (!validation.ok || validation.source !== 'storage') {
      const reason = validation.ok ? validation.reason : undefined
      const detail =
        reason === 'unsupported-version'
          ? 'The file uses an unsupported schema version.'
          : reason === 'invalid-json'
            ? 'The file is not valid JSON.'
            : 'The file does not contain valid Leitner data.'
      showNotice(`Import rejected. ${detail}`, 'error')
      return
    }

    const saved = saveAppState(validation.state)
    if (!saved.ok) {
      showNotice(
        saved.error === 'storage-unavailable'
          ? 'Import validated, but browser storage is unavailable. Current data was not changed.'
          : 'Import could not be saved. Current data was not changed.',
        'error',
      )
      return
    }

    setData(validation.state)
    const resumedDeckId =
      validation.state.studySessions.find(
        (session) => session.status === 'in-progress',
      )?.deckId ??
      validation.state.decks[0]?.id ??
      ''
    setSelectedDeckId(resumedDeckId)
    setAnswerRevealed(false)
    setShowCardForm(false)
    setEditingCardId(null)
    setEditingClozeSourceId(null)
    setResultSessionId(getLatestFinishedSessionId(validation.state.studySessions))
    setStorageError(null)
    showNotice('Application data imported successfully.')
  }

  function updateSettings(
    updates: Partial<PersistedAppState['settings']>,
  ) {
    commitData({
      ...data,
      settings: { ...data.settings, ...updates },
    })
  }

  const cardForm = (
    <form className="panel card-form" onSubmit={saveCard}>
      <div className="form-heading">
        <h2>
          {editingClozeSourceId
            ? 'Edit Cloze source'
            : editingCardId
              ? 'Edit flashcard'
              : 'New flashcard'}
        </h2>
        <button
          className="remove-button"
          type="button"
          onClick={() => {
            setShowCardForm(false)
            setEditingCardId(null)
            setEditingClozeSourceId(null)
          }}
          aria-label="Close form"
        >
          ×
        </button>
      </div>
      {!editingCardId && !editingClozeSourceId && selectedDeck && (
        <p className="muted-copy">Adding this card to {selectedDeck.name}.</p>
      )}
      {editingClozeSourceId && (
        <p className="muted-copy">
          Matching placeholders keep their review progress. Cards referenced by sessions are archived if removed.
        </p>
      )}
      {!editingCardId && !editingClozeSourceId && (
        <div className="creation-mode-switch" role="group" aria-label="Flashcard type">
          <button
            type="button"
            className={cardCreationMode === 'single' ? 'active' : ''}
            aria-pressed={cardCreationMode === 'single'}
            onClick={() => setCardCreationMode('single')}
          >
            Single card
          </button>
          <button
            type="button"
            className={cardCreationMode === 'cloze' ? 'active' : ''}
            aria-pressed={cardCreationMode === 'cloze'}
            onClick={() => setCardCreationMode('cloze')}
          >
            Cloze text
          </button>
        </div>
      )}
      {!editingCardId && cardCreationMode === 'cloze' ? (
        <label>
          Text with hidden parts
          <textarea
            value={clozeText}
            onChange={(event) => setClozeText(event.target.value)}
            placeholder="The capital of [[France]] is [[Paris]]."
            rows={5}
            required
          />
          <small>Each [[placeholder]] creates its own flashcard.</small>
        </label>
      ) : (
        <>
          <label>
            Question
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="What do you want to remember?"
              rows={3}
              required
            />
          </label>
          <label>
            Answer
            <textarea
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              placeholder="Write the answer"
              rows={3}
              required
            />
          </label>
        </>
      )}
      <div className="form-actions">
        <button
          className="secondary-button"
          type="button"
          onClick={() => {
            setShowCardForm(false)
            setEditingCardId(null)
            setEditingClozeSourceId(null)
          }}
        >
          Cancel
        </button>
        <button className="primary-button" type="submit">
          {editingClozeSourceId
            ? 'Update source'
            : editingCardId
              ? 'Save changes'
              : 'Create flashcard'}
        </button>
      </div>
    </form>
  )

  return (
    <div className="app-shell">
      <header className="topbar">
        <a
          className="brand"
          href="#"
          aria-label="Leitner home"
          onClick={(event) => {
            event.preventDefault()
            setView('deck')
          }}
        >
          <span className="brand-mark">L</span>
          <span>Leitner</span>
        </a>
        <p>Small steps. Strong memory.</p>
        <nav className="topbar-nav" aria-label="Application views">
          <button
            type="button"
            className={view === 'deck' ? 'active' : ''}
            aria-pressed={view === 'deck'}
            onClick={() => setView('deck')}
          >
            Decks
          </button>
          <button
            type="button"
            className={view === 'all' ? 'active' : ''}
            aria-pressed={view === 'all'}
            onClick={() => setView('all')}
          >
            All flashcards
          </button>
        </nav>
        <div className="topbar-actions">
          <button type="button" className="header-button" onClick={exportAppData}>
            Export
          </button>
          <button
            type="button"
            className="header-button"
            onClick={() => importInputRef.current?.click()}
          >
            Import
          </button>
          <input
            ref={importInputRef}
            className="sr-only"
            type="file"
            accept=".json,application/json"
            onChange={importAppData}
            aria-label="Import Leitner JSON backup"
          />
        </div>
        <span className={`saved-indicator ${storageError ? 'unsaved' : ''}`}>
          <span className="saved-dot" />
          {storageError ? 'Save needs attention' : 'Saved on this device'}
        </span>
      </header>

      <main className="workspace">
        <aside className="sidebar">
          <section className="panel deck-panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">YOUR LIBRARY</p>
                <h2>Decks</h2>
              </div>
              <span className="count-pill">{data.decks.length}</span>
            </div>

            <form className="inline-form" onSubmit={createDeck}>
              <label className="sr-only" htmlFor="deck-name">New deck name</label>
              <input
                id="deck-name"
                value={newDeckName}
                onChange={(event) => setNewDeckName(event.target.value)}
                placeholder="Name a new deck"
                maxLength={80}
                required
              />
              <button className="icon-button add-button" type="submit" aria-label="Create deck">
                +
              </button>
            </form>

            {data.decks.length === 0 ? (
              <p className="empty-copy">Create your first deck to get started.</p>
            ) : (
              <ul className="deck-list">
                {data.decks.map((deck) => {
                  const cards = data.flashcards.filter(
                    (card) => card.deckId === deck.id && !card.archived,
                  )
                  const dueCount = getDueCards(cards, new Date()).length
                  return (
                    <li className="deck-item" key={deck.id}>
                      <button
                        type="button"
                        className={`deck-select ${deck.id === selectedDeckId ? 'selected' : ''}`}
                        onClick={() => {
                          setSelectedDeckId(deck.id)
                          setNotice('')
                        }}
                      >
                        <span className="deck-icon">▤</span>
                        <span className="deck-copy">
                          <strong>{deck.name}</strong>
                          <small>{cards.length} cards</small>
                        </span>
                        {dueCount > 0 && <span className="due-pill">{dueCount}</span>}
                      </button>
                      <button
                        type="button"
                        className="remove-button"
                        onClick={() => deleteDeck(deck.id)}
                        aria-label={`Delete ${deck.name}`}
                        title="Delete deck"
                      >
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className="panel study-controls">
            <p className="eyebrow">READY WHEN YOU ARE</p>
            <h2>Study time</h2>
            <p className="muted-copy">
              {activeSession
                ? 'You have an unfinished session.'
                : `${dueCards.length} ${dueCards.length === 1 ? 'card' : 'cards'} due in this deck.`}
            </p>
            {activeSession ? (
              <button
                className="primary-button full-button"
                type="button"
                onClick={() => startOrResumeStudy()}
              >
                Continue {activeSession.mode === 'timed' ? 'timed' : 'normal'} session
                <span aria-hidden="true">→</span>
              </button>
            ) : (
              <div className="study-mode-buttons">
                <button
                  className="primary-button full-button"
                  type="button"
                  disabled={!selectedDeck || dueCards.length === 0}
                  onClick={() => startOrResumeStudy('normal')}
                >
                  Normal study <span aria-hidden="true">→</span>
                </button>
                <button
                  className="secondary-button full-button"
                  type="button"
                  disabled={!selectedDeck || dueCards.length === 0}
                  onClick={() => startOrResumeStudy('timed')}
                >
                  15-second timed study
                </button>
              </div>
            )}
            <div className="settings-divider" />
            <label className="toggle-row">
              <span>
                <strong>Test mode</strong>
                <small>Use minutes instead of days</small>
              </span>
              <input
                type="checkbox"
                checked={data.settings.testMode}
                onChange={(event) => updateSettings({ testMode: event.target.checked })}
              />
            </label>
            {data.settings.testMode && (
              <label className="interval-row">
                <span>Box 1 interval</span>
                <span className="number-field">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={data.settings.testIntervalMinutes}
                    onChange={(event) => {
                      const minutes = Number(event.target.value)
                      if (Number.isFinite(minutes) && minutes > 0) {
                        updateSettings({ testIntervalMinutes: minutes })
                      }
                    }}
                  />
                  <span>min</span>
                </span>
              </label>
            )}
          </section>
        </aside>

        <section className="main-column">
          {storageError && (
            <div className="message-banner warning" role="status">{storageError}</div>
          )}
          {notice && (
            <div className={`message-banner ${noticeKind === 'error' ? 'error' : ''}`} role="status">
              {notice}
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">×</button>
            </div>
          )}

          {resultSession && resultStatistics && (
            <section className="panel session-results" aria-label="Study session results">
              <div className="session-results-heading">
                <div>
                  <p className="eyebrow">SESSION COMPLETE</p>
                  <h2>
                    {data.decks.find((deck) => deck.id === resultSession.deckId)?.name ??
                      'Study session'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="remove-button"
                  onClick={() => setResultSessionId(null)}
                  aria-label="Dismiss session results"
                >
                  ×
                </button>
              </div>
              <dl className="session-statistics">
                <div><dt>Correct</dt><dd>{resultStatistics.correct}</dd></div>
                <div><dt>Incorrect</dt><dd>{resultStatistics.incorrect}</dd></div>
                <div><dt>Success</dt><dd>{resultStatistics.successPercentage}%</dd></div>
                <div><dt>Duration</dt><dd>{formatDuration(resultStatistics.durationMs)}</dd></div>
                <div>
                  <dt>Boxes changed</dt>
                  <dd>
                    {resultStatistics.boxChanges === null
                      ? 'Not recorded'
                      : resultStatistics.boxChanges}
                  </dd>
                </div>
                {resultSession.mode === 'timed' && (
                  <div><dt>Timed out</dt><dd>{resultStatistics.timedOut}</dd></div>
                )}
              </dl>
              {resultStatistics.boxChanges === null && (
                <p className="statistics-note">
                  Box-change totals are unavailable for this older saved session.
                </p>
              )}
            </section>
          )}

          {activeSession && (
            <section className="study-card panel">
              <div className="study-card-topline">
                <div>
                  <p className="eyebrow">STUDY SESSION</p>
                  <h2>{data.decks.find((deck) => deck.id === activeSession.deckId)?.name}</h2>
                </div>
                <div className="study-status">
                  {activeSession.mode === 'timed' && (
                    <span
                      className={`timer-display ${
                        (remainingSeconds ?? TIMED_CARD_SECONDS) <= 5 ? 'warning' : ''
                      }`}
                      role="timer"
                      aria-label={`${remainingSeconds ?? TIMED_CARD_SECONDS} seconds remaining`}
                    >
                      {remainingSeconds ?? TIMED_CARD_SECONDS}s
                    </span>
                  )}
                  <span className="progress-label">
                    {Math.min(activeSession.currentIndex + 1, activeSession.cardIds.length)}
                    <span> / {activeSession.cardIds.length}</span>
                  </span>
                  <button
                    className="finish-session-button"
                    type="button"
                    onClick={finishStudySession}
                  >
                    Finish early
                  </button>
                </div>
              </div>
              {activeCard ? (
                <>
                  <div className="progress-track">
                    <span
                      style={{
                        width: `${(activeSession.currentIndex / activeSession.cardIds.length) * 100}%`,
                      }}
                    />
                  </div>
                  <p className="card-label">QUESTION</p>
                  <p className="study-question">{activeCard.question}</p>
                  {answerRevealed ? (
                    <div className="answer-reveal">
                      <p className="card-label">ANSWER</p>
                      <p>{activeCard.answer}</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="secondary-button reveal-button"
                      onClick={() => setAnswerRevealed(true)}
                    >
                      Reveal answer
                    </button>
                  )}
                  {answerRevealed && (
                    <div className="answer-actions">
                      <button
                        className="incorrect-button"
                        type="button"
                        onClick={() => submitStudyAnswer('incorrect')}
                      >
                        <span aria-hidden="true">↻</span> Didn’t know
                      </button>
                      <button
                        className="correct-button"
                        type="button"
                        onClick={() => submitStudyAnswer('correct')}
                      >
                        <span aria-hidden="true">✓</span> Got it
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="empty-copy">This session has no remaining card to display.</p>
              )}
            </section>
          )}

          {view === 'all' ? (
            <>
              <div className="content-heading">
                <div>
                  <p className="eyebrow">YOUR LIBRARY</p>
                  <h1>All Flashcards</h1>
                  <p className="muted-copy">
                    {activeCards.length} total · {dueCardIds.size} due for review
                  </p>
                </div>
                <button
                  className="primary-button"
                  type="button"
                  disabled={!selectedDeck}
                  onClick={openNewCardForm}
                  title={selectedDeck ? `Add to ${selectedDeck.name}` : 'Create a deck first'}
                >
                  <span aria-hidden="true">+</span> Add card
                </button>
              </div>

              <section className="panel all-cards-toolbar" aria-label="Search and filter flashcards">
                <label className="search-field">
                  <span aria-hidden="true">⌕</span>
                  <input
                    type="search"
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                    placeholder="Search questions and answers"
                    aria-label="Search questions and answers"
                  />
                </label>
                <div className="filter-group" role="group" aria-label="Filter by review status">
                  {CARD_FILTER_OPTIONS.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      className={cardFilter === value ? 'active' : ''}
                      aria-pressed={cardFilter === value}
                      onClick={() => setCardFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>

              {showCardForm && cardForm}
              {visibleCards.length === 0 ? (
                <div className="panel empty-state">
                  <div className="empty-illustration">⌕</div>
                  <h2>{activeCards.length === 0 ? 'No flashcards yet' : 'No matching flashcards'}</h2>
                  <p>
                    {activeCards.length === 0
                      ? 'Create a deck and add a flashcard to see it here.'
                      : 'Try a different search or review-status filter.'}
                  </p>
                </div>
              ) : (
                <div className="flashcard-list">{flashcardItems}</div>
              )}
            </>
          ) : selectedDeck ? (
            <>
              <div className="content-heading">
                <div>
                  <p className="eyebrow">DECK</p>
                  <h1>{selectedDeck.name}</h1>
                  <p className="muted-copy">
                    {deckCards.length} {deckCards.length === 1 ? 'flashcard' : 'flashcards'}
                    {dueCards.length > 0 ? ` · ${dueCards.length} ready to review` : ''}
                  </p>
                </div>
                <button className="primary-button" type="button" onClick={openNewCardForm}>
                  <span aria-hidden="true">+</span> Add flashcard
                </button>
              </div>

              {showCardForm && cardForm}

              {deckCards.length === 0 ? (
                <div className="panel empty-state">
                  <div className="empty-illustration">✳</div>
                  <h2>Your deck is ready</h2>
                  <p>Add your first flashcard. New cards are available to study right away.</p>
                  <button className="secondary-button" type="button" onClick={openNewCardForm}>
                    Create a flashcard
                  </button>
                </div>
              ) : (
                <div className="flashcard-list">{flashcardItems}</div>
              )}
            </>
          ) : (
            <div className="panel welcome-state">
              <span className="welcome-icon">✳</span>
              <p className="eyebrow">WELCOME TO LEITNER</p>
              <h1>Make learning stick.</h1>
              <p>Create a deck, add a few flashcards, and start reviewing what’s due.</p>
            </div>
          )}
        </section>
      </main>
      <footer className="footer">
        Your decks stay in this browser <span>·</span> Review a little, remember a lot.
      </footer>
    </div>
  )
}

export default App

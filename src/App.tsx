import { useState, type FormEvent } from 'react'
import {
  getDueCards,
  reviewFlashcard,
} from './domain/leitner'
import type {
  Flashcard,
  StudyAnswerResult,
} from './models'
import {
  createDefaultAppState,
  loadAppState,
  saveAppState,
  type PersistedAppState,
} from './persistence/storage'
import './App.css'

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
  const [newDeckName, setNewDeckName] = useState('')
  const [showCardForm, setShowCardForm] = useState(false)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [answerRevealed, setAnswerRevealed] = useState(false)

  const selectedDeck = data.decks.find((deck) => deck.id === selectedDeckId)
  const activeSession = data.studySessions.find(
    (session) => session.status === 'in-progress',
  )
  const activeCard = activeSession
    ? data.flashcards.find(
        (card) => card.id === activeSession.cardIds[activeSession.currentIndex],
      )
    : undefined
  const deckCards = selectedDeck
    ? data.flashcards.filter((card) => card.deckId === selectedDeck.id)
    : []
  const dueCards = getDueCards(deckCards, new Date())

  function commitData(nextData: PersistedAppState) {
    setData(nextData)
    const result = saveAppState(nextData)
    setStorageError(
      result.ok
        ? null
        : result.error === 'storage-unavailable'
          ? 'Could not access browser storage. Changes are only in memory.'
          : 'Could not save changes. Please check the application state.',
    )
  }

  function createDeck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newDeckName.trim()
    if (!name) return
    if (data.decks.some((deck) => deck.name.toLowerCase() === name.toLowerCase())) {
      setNotice('A deck with that name already exists.')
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
    setNotice(`Created “${name}”.`)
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
    })
    if (selectedDeckId === deckId) setSelectedDeckId(nextDecks[0]?.id ?? '')
    setNotice(`Deleted “${deck.name}”.`)
  }

  function openNewCardForm() {
    setEditingCardId(null)
    setQuestion('')
    setAnswer('')
    setShowCardForm(true)
  }

  function editCard(card: Flashcard) {
    setEditingCardId(card.id)
    setQuestion(card.question)
    setAnswer(card.answer)
    setShowCardForm(true)
  }

  function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedDeck) return
    const cleanQuestion = question.trim()
    const cleanAnswer = answer.trim()
    if (!cleanQuestion || !cleanAnswer) return

    if (editingCardId) {
      const nextCards = data.flashcards.map((card) =>
        card.id === editingCardId
          ? { ...card, question: cleanQuestion, answer: cleanAnswer }
          : card,
      )
      commitData({ ...data, flashcards: nextCards })
      setNotice('Flashcard updated.')
    } else {
      const now = new Date().toISOString()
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
      setNotice('Flashcard created and ready to study.')
    }

    setShowCardForm(false)
    setEditingCardId(null)
    setQuestion('')
    setAnswer('')
  }

  function deleteCard(cardId: string) {
    const card = data.flashcards.find((item) => item.id === cardId)
    if (!card || !window.confirm('Delete this flashcard?')) return
    commitData({
      ...data,
      flashcards: data.flashcards.filter((item) => item.id !== cardId),
      studySessions: data.studySessions.filter(
        (session) => !session.cardIds.includes(cardId),
      ),
    })
    setNotice('Flashcard deleted.')
  }

  function startOrResumeStudy() {
    if (activeSession) {
      setSelectedDeckId(activeSession.deckId)
      setNotice('Resumed your unfinished study session.')
      return
    }
    if (!selectedDeck || dueCards.length === 0) {
      setNotice('No cards are due for this deck right now.')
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
          mode: 'normal',
          cardIds: dueCards.map((card) => card.id),
          currentIndex: 0,
          answers: [],
          status: 'in-progress',
          startedAt: now,
        },
      ],
    })
    setAnswerRevealed(false)
    setNotice('')
  }

  function submitStudyAnswer(result: Extract<StudyAnswerResult, 'correct' | 'incorrect'>) {
    if (!activeSession || !activeCard) return
    const now = new Date()
    const nextIndex = activeSession.currentIndex + 1
    const updatedSession = {
      ...activeSession,
      currentIndex: nextIndex,
      answers: [
        ...activeSession.answers,
        {
          cardId: activeCard.id,
          result,
          answeredAt: now.toISOString(),
        },
      ],
      status:
        nextIndex >= activeSession.cardIds.length
          ? ('finished' as const)
          : ('in-progress' as const),
    }
    commitData({
      ...data,
      flashcards: data.flashcards.map((card) =>
        card.id === activeCard.id
          ? reviewFlashcard(card, result, data.settings, now)
          : card,
      ),
      studySessions: data.studySessions.map((session) =>
        session.id === activeSession.id ? updatedSession : session,
      ),
    })
    setAnswerRevealed(false)
    if (updatedSession.status === 'finished') {
      setNotice('Study session complete. Great work!')
    }
  }

  function updateSettings(
    updates: Partial<PersistedAppState['settings']>,
  ) {
    commitData({
      ...data,
      settings: { ...data.settings, ...updates },
    })
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Leitner home">
          <span className="brand-mark">L</span>
          <span>Leitner</span>
        </a>
        <p>Small steps. Strong memory.</p>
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
                  const cards = data.flashcards.filter((card) => card.deckId === deck.id)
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
            <button
              className="primary-button full-button"
              type="button"
              disabled={!selectedDeck}
              onClick={startOrResumeStudy}
            >
              {activeSession ? 'Continue session' : 'Study due cards'}
              <span aria-hidden="true">→</span>
            </button>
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
            <div className="message-banner" role="status">
              {notice}
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">×</button>
            </div>
          )}

          {activeSession && (
            <section className="study-card panel">
              <div className="study-card-topline">
                <div>
                  <p className="eyebrow">STUDY SESSION</p>
                  <h2>{data.decks.find((deck) => deck.id === activeSession.deckId)?.name}</h2>
                </div>
                <span className="progress-label">
                  {Math.min(activeSession.currentIndex + 1, activeSession.cardIds.length)}
                  <span> / {activeSession.cardIds.length}</span>
                </span>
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

          {selectedDeck ? (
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

              {showCardForm && (
                <form className="panel card-form" onSubmit={saveCard}>
                  <div className="form-heading">
                    <h2>{editingCardId ? 'Edit flashcard' : 'New flashcard'}</h2>
                    <button
                      className="remove-button"
                      type="button"
                      onClick={() => setShowCardForm(false)}
                      aria-label="Close form"
                    >
                      ×
                    </button>
                  </div>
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
                  <div className="form-actions">
                    <button className="secondary-button" type="button" onClick={() => setShowCardForm(false)}>
                      Cancel
                    </button>
                    <button className="primary-button" type="submit">
                      {editingCardId ? 'Save changes' : 'Create flashcard'}
                    </button>
                  </div>
                </form>
              )}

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
                <div className="flashcard-list">
                  {deckCards.map((card) => {
                    const isDue = getDueCards([card], new Date()).length > 0
                    return (
                      <article className="panel flashcard-item" key={card.id}>
                        <div className="flashcard-content">
                          <div className="flashcard-meta">
                            <span className="box-pill">BOX {card.box}</span>
                            <span className={isDue ? 'review-status due-status' : 'review-status'}>
                              {isDue ? 'Due now' : `Next review ${new Date(card.nextReviewAt).toLocaleDateString()}`}
                            </span>
                          </div>
                          <h3>{card.question}</h3>
                          <p>{card.answer}</p>
                        </div>
                        <div className="flashcard-actions">
                          <button type="button" onClick={() => editCard(card)}>Edit</button>
                          <button type="button" onClick={() => deleteCard(card.id)}>Delete</button>
                        </div>
                      </article>
                    )
                  })}
                </div>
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

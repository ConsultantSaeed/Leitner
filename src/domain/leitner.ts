import type {
  Flashcard,
  ISO8601DateString,
  LeitnerBox,
  Settings,
  StudyAnswerResult,
} from '../models'

const DAY_MULTIPLIERS: Record<LeitnerBox, number> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
}

const MINUTES_PER_DAY = 24 * 60
const MILLISECONDS_PER_MINUTE = 60 * 1000

export function getNextLeitnerBox(
  currentBox: LeitnerBox,
  result: StudyAnswerResult,
): LeitnerBox {
  if (result === 'incorrect' || result === 'timedOut') {
    return 1
  }

  switch (currentBox) {
    case 1:
      return 2
    case 2:
      return 3
    case 3:
      return 4
    case 4:
    case 5:
      return 5
  }
}

export function getReviewIntervalMinutes(
  box: LeitnerBox,
  settings: Settings,
): number {
  const multiplier = DAY_MULTIPLIERS[box]

  if (settings.testMode) {
    return settings.testIntervalMinutes * multiplier
  }

  return multiplier * MINUTES_PER_DAY
}

export function calculateNextReviewAt(
  box: LeitnerBox,
  settings: Settings,
  now: Date,
): ISO8601DateString {
  const intervalMinutes = getReviewIntervalMinutes(box, settings)
  const nextReviewTime =
    now.getTime() + intervalMinutes * MILLISECONDS_PER_MINUTE

  return new Date(nextReviewTime).toISOString()
}

export function reviewFlashcard(
  card: Flashcard,
  result: StudyAnswerResult,
  settings: Settings,
  now: Date,
): Flashcard {
  const nextBox = getNextLeitnerBox(card.box, result)

  return {
    ...card,
    box: nextBox,
    nextReviewAt: calculateNextReviewAt(nextBox, settings, now),
  }
}

export function isCardDue(card: Flashcard, now: Date): boolean {
  return new Date(card.nextReviewAt).getTime() <= now.getTime()
}

export function getDueCards(
  cards: readonly Flashcard[],
  now: Date,
): Flashcard[] {
  return cards
    .filter((card) => isCardDue(card, now))
    .sort(
      (firstCard, secondCard) =>
        new Date(firstCard.nextReviewAt).getTime() -
        new Date(secondCard.nextReviewAt).getTime(),
    )
}

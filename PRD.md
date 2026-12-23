# Product Requirements Document (PRD)

> **Authorship and AI Assistance:** This document was initially drafted by the student based on the assignment requirements and personal design decisions. It was subsequently reviewed, refined, and edited with AI assistance. The student remains responsible for the requirements, implementation decisions, and final verification.

## 1. Product Overview

The Leitner Box application is designed to help users learn vocabulary, meanings, and word usage through a digital flashcard system based on the Leitner method.

Users can create flashcards and organize them into different decks. Each flashcard belongs to one of five Leitner boxes. Cards are presented during study sessions according to their current box and corresponding review interval.

Study sessions can be conducted either in normal mode or in timed mode. After reviewing a card, the user indicates whether the answer was correct. A correct answer moves the card to the next box, while an incorrect answer moves it back to the first box.

The application is entirely client-side and stores all application data locally using the browser's LocalStorage.

## 2. Product Features

### 2.1 Deck and Flashcard Management

- Users can create, view, edit, and delete decks.
- Each deck has a unique ID and a name.
- Deck names must not be empty or duplicated.
- The deck list displays the total number of flashcards and the number of cards currently due for review.
- Users can create, view, edit, and delete flashcards within a deck.
- Each flashcard contains a question and an answer.
- Flashcard questions and answers must not be empty.
- Deleting a deck also deletes its associated flashcards and unfinished study session. The user must confirm before deletion.

### 2.2 Leitner System

The application uses five Leitner boxes. Each flashcard has its own box number and next review time.

The review intervals are:

| Box | Review Interval |
|---|---:|
| Box 1 | 1 day |
| Box 2 | 2 days |
| Box 3 | 4 days |
| Box 4 | 8 days |
| Box 5 | 16 days |

The card transition rules are:

- A correct answer moves the card to the next box.
- An incorrect answer moves the card back to Box 1.
- A correct answer in Box 5 keeps the card in Box 5.
- The next review time is calculated using the interval of the card's new box.
- Every newly created flashcard starts in Box 1 and is immediately available for review.

The Leitner logic must be implemented independently of UI components.

For testing purposes, the application must provide a setting that changes the review intervals from days to minutes.

### 2.3 Study Sessions

Users can start a study session for a selected deck. Only cards whose review time has arrived or passed are eligible for the session.

Session requirements:

- Due cards are presented in ascending order of their next review time, starting with the oldest due card.
- The question is displayed first. The user can then reveal the answer.
- After viewing the answer, the user selects either "I knew it" or "I didn't know it".
- After each response, the card's review state is updated and the next card is displayed.
- The session displays the total number of cards and the number of correct and incorrect answers.
- Users can finish a session early.
- Unanswered cards must remain unchanged.
- Only one unfinished study session is allowed at a time.
- An unfinished session must be saved and restored after a page reload, continuing from the appropriate card with previously recorded answers preserved.
- If no cards are due, the application must not start a session and must display the nearest upcoming review time.

At the end of a session, the application displays:

- Number of correct answers.
- Number of incorrect answers.
- Success percentage.
- Total session duration.
- Number of cards whose Leitner box changed.
- In timed mode, the number of cards that timed out.

### 2.4 Timed Study Mode

The application provides an optional timed mode for study sessions.

- The user has 15 seconds for each card.
- The timer starts when the question is displayed and continues until the answer is submitted.
- The timer continues running after the answer is revealed.
- A visual warning is displayed during the final 5 seconds.
- If the timer expires, the card is automatically recorded as an incorrect answer and the next card is displayed.
- The timer must work correctly when the user switches browser tabs.
- A card must never be submitted more than once, including when a timeout and user interaction occur close together.
- After a page reload, the timer for the current card restarts from the beginning.

### 2.5 Search and Filtering

The application provides an "All Cards" page.

- Users can search flashcards by question or answer.
- Search must match both fields simultaneously.
- English text search must be case-insensitive.
- Users can filter cards by review status:
  - Due for review.
  - Not due for review.
  - All cards.
- Search and filtering must work together.
- Filtering must not modify or replace the original flashcard data.

### 2.6 Import and Export

Users can export decks and flashcards as a JSON file and import them later.

- Exported data must include the information necessary to restore decks and flashcards.
- The application must validate imported JSON data before accepting it.
- Invalid files must be rejected.
- Importing an invalid file must not modify or corrupt existing application data.

### 2.7 Cloze Flashcards

The application supports Cloze flashcards, allowing users to create multiple flashcards from a single text containing blanks.

- Users can enter text containing placeholders in the `[[...]]` format.
- Each placeholder generates a separate flashcard.
- In each generated card, the corresponding placeholder is hidden in the question and revealed when the answer is shown.
- Each generated card has its own Leitner box and review time.
- When the original text is edited, only cards corresponding to newly added placeholders should be created and cards corresponding to removed placeholders should be deleted.
- Existing cards that correspond to unchanged placeholders must preserve their Leitner box and review time.
- Invalid text, including unclosed placeholders or text without valid placeholders, must be rejected.

### 2.8 User Interface and Responsiveness

- The application must provide pages for decks, flashcards, study sessions, all cards, and settings.
- Users must be able to navigate between these pages.
- The interface must be responsive and usable on different screen sizes, including mobile devices.
- Appropriate empty, error, and loading states must be provided.
- A limited color palette should be defined using CSS variables.
- Consistent spacing and font-size scales should be used.
- The study session interface should keep the flashcard as its main visual focus.
- Simple CSS transitions are sufficient. Animations must not delay user interactions or make the application slower.
- Animations should respect the `prefers-reduced-motion` setting.

### 2.9 Data Persistence

All application data must be stored automatically in browser LocalStorage.

The following information must persist:

- Decks.
- Flashcards.
- Leitner box assignments and review times.
- Unfinished study sessions.
- Application settings.

Data must remain available after refreshing the page or closing and reopening the browser.

The application must handle empty, missing, or invalid stored data without crashing.

## 3. Bonus Features

The following features are optional and should not take priority over mandatory requirements.

### 3.1 Undo and Redo

- Available in normal study sessions only.
- Undo restores the previous card state and session statistics.
- Redo reapplies the undone answer.
- Recording a new answer after Undo clears the previous Redo history.
- Undo and Redo are disabled in timed mode.
- The history is cleared after a page reload or when the session ends.

### 3.2 Written Quiz

Users can start an independent written quiz for a selected deck.

- The question is displayed first, and the user types an answer.
- The application then displays the result and the correct answer.
- Leading and trailing whitespace must be ignored when comparing answers.
- At the end, the application displays the number of correct and incorrect answers.
- For each incorrect answer, the application displays the question, the user's submitted answer, and the correct answer.
- Written quizzes must not modify flashcard Leitner boxes or review times.

## 4. Core Data Entities

The application must define its data structures using TypeScript types or interfaces.

The main entities are:

### Deck

- Unique ID.
- Name.
- Collection of associated flashcards, represented through their deck relationship.

### Flashcard

- Unique ID.
- Question.
- Answer.
- Deck ID.
- Leitner box number (1–5).
- Next review time.

Additional structures must be defined for:

### Study Session

The data required to represent an active or completed study session, including its progress, recorded answers, and relevant statistics.

### Settings

Application settings, including the review interval testing mode and its configuration.

## 5. Technical Constraints

- The application must be built with React and TypeScript.
- It must be entirely client-side and must not depend on a backend.
- All application data must be stored in LocalStorage.
- Vite and pnpm are the suggested project setup and package management tools.
- React Router may be used for page navigation.
- Additional dependencies should only be introduced when necessary, and their purpose must be documented.
- TypeScript types and interfaces should be explicitly defined.
- Avoid unnecessary use of `any`, type assertions (`as`), and `@ts-ignore`.
- The Leitner business logic must remain separate from UI components.
- Avoid unnecessary code duplication and dependencies.

## 6. Out of Scope

The following capabilities are not part of the planned application:

- Backend services or server-side data storage.
- User authentication and multi-user support.
- Cloud synchronization across devices.
- Native mobile applications.
- Real-time collaboration between users.

## 7. Definition of Done

The project is considered complete when:

- All mandatory features specified in the assignment are implemented.
- Deck and flashcard management work correctly, including form validation.
- The five-box Leitner logic follows the specified transition rules and review intervals.
- The testing mode correctly changes review intervals from days to minutes.
- Study sessions work correctly, including saving and resuming unfinished sessions.
- Timed sessions correctly handle timeouts, tab switching, and duplicate submissions.
- Session results display all required statistics.
- Search and filtering work together correctly.
- JSON import and export work, and invalid imports do not modify existing data.
- Cloze flashcards are generated and edited without losing the review state of unchanged cards.
- All application data persists correctly through LocalStorage.
- The interface is responsive and handles empty, error, and loading states appropriately.
- The Leitner logic is separated from UI components.
- The project passes the required manual tests.
- TypeScript type-checking and the production build complete without errors.
- The code does not contain unjustified uses of `any`, `as`, or `@ts-ignore`.
# Leitner Box

A client-side flashcard application based on the Leitner spaced-repetition system, built with React and TypeScript.

## Overview

The application helps users organize flashcards into decks and review them using a five-box Leitner system.

It supports regular and timed study sessions, flashcard management, search and filtering, JSON import/export, and Cloze flashcards.

All application data is stored locally in the browser using LocalStorage. No backend is required.

## Technology Stack

- React
- TypeScript
- Vite
- pnpm
- Browser LocalStorage

## Getting Started

### Prerequisites

- Node.js
- pnpm

### Installation

Clone the repository and navigate to the project directory:

```bash
git clone <repository-url>
cd <project-directory>
```

Install dependencies:

```bash
pnpm install
```

### Run the Development Server

```bash
pnpm dev
```

Open the local URL displayed in the terminal.

### Build for Production

```bash
pnpm build
```

## Project Documentation

- `PRD.md` — Product requirements and planned features.
- `AGENTS.md` — Instructions and development guidelines for AI coding agents.

## Data Storage

Application data is stored in the browser's LocalStorage. Data is therefore local to the browser and is not automatically synchronized across devices.

## Project Status

Under development.
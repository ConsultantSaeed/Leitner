# Agent Instructions

**Authorship and AI Assistance:** This document was initially drafted by the student based on the assignment requirements and personal design decisions. It was subsequently reviewed, refined, and edited with AI assistance. The student remains responsible for the requirements, implementation decisions, and final verification.

## 1. Project Context

This project is a client-side Leitner Box application built with React and TypeScript.

- Follow `PRD.md` as the primary source of product requirements.
- Do not introduce features or change existing requirements without the student's approval.
- If a requirement is ambiguous or conflicts with an earlier decision, ask for clarification before proceeding.
- Keep assignment requirements separate from additional design decisions.

## 2. Technology and Architecture

- Use React, TypeScript, Vite, and pnpm.
- The application must remain entirely client-side.
- Use browser LocalStorage for application data persistence.
- Keep Leitner business logic independent of React UI components.
- Separate data models, business logic, persistence, and UI responsibilities.
- Define explicit TypeScript types and interfaces for application data.
- Prefer simple, maintainable solutions over unnecessary abstraction.

## 3. Coding Standards

- Use meaningful and consistent names for variables, functions, components, and types.
- Avoid unnecessary code duplication and dependencies.
- Avoid unjustified use of `any`, type assertions (`as`), and `@ts-ignore`.
- Keep components focused and avoid mixing unrelated responsibilities.
- Do not modify unrelated files or project configuration without a clear reason.

## 4. Development Workflow

- Work incrementally, following the project's implementation phases.
- Before major architectural or product decisions, present the available options, trade-offs, and a recommendation. Wait for the student's approval.
- Before important implementation changes, explain the proposed approach and affected files. Wait for approval.
- Routine, small implementation tasks and straightforward bug fixes do not require separate approval.
- Implement only the approved scope.
- After each task, inspect the changes and report the modified files.
- Do not proceed to the next major task while the current task has unresolved issues.

## 5. Testing Requirements

- The student will provide the main test scenarios for each feature.
- Execute the provided scenarios and report the result of each one.
- Suggest additional edge cases when relevant, but do not silently expand the implementation scope.
- Check relevant error and boundary conditions.
- Run TypeScript type-checking and the production build using the available project scripts.
- Do not claim that a task is complete if tests fail or important issues remain unresolved.

## 6. Project Restrictions

- Do not introduce a backend, authentication, or cloud storage.
- Do not add dependencies unless they are necessary. Explain their purpose before introducing them.
- Do not replace original application data with temporary or filtered results.
- Preserve existing functionality when modifying or refactoring code.
- Keep `node_modules/`, `dist/`, logs, and local environment files out of version control.
- Do not make unrelated changes to the repository structure.

## 7. Communication

For each task:
1. Briefly explain the task and proposed approach.
2. Identify important decisions that require approval.
3. Implement the approved changes.
4. Report modified files and relevant test results.
5. Mention unresolved issues and the next recommended step.
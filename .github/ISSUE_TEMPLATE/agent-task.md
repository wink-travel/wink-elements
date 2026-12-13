---
name: Task (agent-friendly)
about: A single, well-specified change that a human or an automation agent can pick up without guessing
title: "<type>(<scope>): <one-line summary>"
labels: []
---

<!--
One concern per issue. Epics and audits get declined by automation.
Add the `agent-ready` label only once every section below is filled in, and never together with `Needs triage`.
This repo's constraints are listed below; an agent will follow them, so please read them too.
-->

**Where:** File path(s) or module, e.g. `src/...`

**Problem / goal:**
What is wrong, missing or wanted, and why. Quote the current text, error or behaviour.

**Change wanted:**
The specific outcome. If there are two reasonable interpretations, say which one you mean.

**Source of truth:**
The Wink web components documentation and CLAUDE.md in this repo.
<!-- Required for anything about product behaviour, pricing, availability, legal terms or API contracts. Link the spec, schema, doc or file. -->

**Done when:**
- [ ] <specific, checkable outcome>
- [ ] No unrelated files changed

**Stack:** TypeScript package `@wink/elements` (npm): loads the Wink CDN bundle and ships types for the 8 Wink custom elements. Vitest, ESLint, Husky, commitlint.

**Verify with:**
- `npm ci`, then lint, type-check and tests as in package.json

**Constraints for this repository:**
- Follow CLAUDE.md. Commits must satisfy commitlint (conventional commits).
- Types must match the real custom-element attributes; do not invent attributes.
- Do not run `release.bash`, publish to npm or tag.

**Out of scope:** hosting, deploy, CI and release configuration, and anything the constraints above rule out.

# ADR 014: Required DOM elements throw when missing (`requireEl`)

Date: 2026-12-08
Status: **Accepted** (user decisions, 2026-12-08: the throw, the phasing, a per-phase `sec-audit` ceiling that tracks the actual ignore count, and the `optionalEl` helper).
Deciders: User, Architect
Related stories: TEST-3 (Required-DOM contract)
Contract: [`contracts/required-dom.md`](../../contracts/required-dom.md)
Background: [`docs/test-suite-audit-2026-12.md`](../test-suite-audit-2026-12.md) (strategy 7)

## Context

App modules in `app/` look elements up with `document.getElementById` and guard the result: 340 call sites in 17 modules, plus about 85 more behind local aliases. About 110 use `?.` and 52 use `if (!el)`. Global Jest coverage is fixed at 100/100/100/100 (decision of 8 Dec 2026, no per-path thresholds). Every guard therefore needs a test that deletes the element. There are about 75 such tests, and they cover branches the shipped app can't reach. Eleven guards are hidden behind `istanbul ignore` instead ("always present in the app shell").

`app/index.html` and the JS chunks come out of one Vite build. Lazy chunks are content-hashed and referenced from the main chunk of the same build. A page can only load its own chunks, or fail to load one, which `_lazyLoad` already handles. A missing static ID is therefore a build bug, not a runtime condition.

## Options considered

1. **Throw (`requireEl`).** A missing required element throws `Error("Required element #<id> is missing from the page")`. A registry and two contract tests tie the code to `index.html`. Dead guards and their tests are deleted.
2. **Log and skip.** The helper returns `null` after `console.warn`, and callers keep a guard. The branch is still there, so either the 75 tests stay or the branches go under `istanbul ignore`. That removes no tests and grows the ignore budget past 40. It also hides the bug at runtime: a card silently stops working, and a user only notices if they look for it.
3. **Per-path coverage thresholds.** Lower branch thresholds for DOM-heavy modules and delete the missing-element tests. The user rejected this on 8 Dec 2026. It loosens the gate for real logic in the same files, the thresholds would drift, and devsecops blocks any coverage drop.
4. **Keep the status quo.** Rejected: about 75 tests that test nothing users can see, and no check that code and markup agree.

## Decision

Option 1.
- `app/dom.js` exports `requireEl(id)`, which throws, and `optionalEl(id)`, a pass-through used only for lookups classified as optional.
- `tests/fixtures/dom-contract.js` is the single registry of required, runtime-created, optional and dynamic IDs. It is not shipped.
- `tests/dom-contract.test.js` checks two things: every required ID exists exactly once in `index.html`, and every lookup in `app/` is classified.
- Guards stay only for the reasons listed in the contract: boot probe, state-dependent elements, focus fallbacks, and deliberately optional UI. Storage, clipboard and `matchMedia` guards are not DOM lookups and stay as they are.
- Delivery takes five PRs, `tools.js` first, each reviewed by devsecops.

## Consequences

- About 75 tests and most of the roughly 160 existence guards are removed. The `istanbul ignore` count falls from 28 to about 18, and no new ignores are added. Each phase lowers the `sec-audit` ceiling to the new count.
- A markup or code mismatch fails CI in three places: the contract test (static), unit tests (which now mount the real shell), and E2E (`pageerror`). In production, the same mismatch would throw. The affected card or init path stops with a clear error in the console instead of degrading silently. This risk is accepted because the three gates catch it before release.
- Unit tests for migrated modules must mount the real `index.html` (`mountAppDOM()`, or `mountAppFragment()` for leaf modules). Hand-written partial fixtures go away, along with their drift from the shell.
- Builders maintain the registry in the same PR as each markup or lookup change. Renaming an ID touches `index.html`, the code and the registry together.
- Hard to reverse: once the guards and tests are gone, going back to log-and-skip would mean restoring both. The registry makes the inventory easy to rebuild if that is ever needed.

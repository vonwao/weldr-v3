# WELDR — Architecture Decisions

*Decided: 2026-02-03*

This document captures the key architectural decisions for WELDR v3. These are locked in unless we discover a strong reason to revisit.

---

## Decision 1: Sync Trigger

**Question:** When do changes leave the local machine?

**Options Considered:**
| Trigger | Pros | Cons |
|---------|------|------|
| On every save | Instant, simple | Too noisy, incomplete code |
| Debounced (3-5s after last change) | Less noise | Still might sync broken code |
| On "valid" state (linter passes) | Only syncs working code | Latency, what if code never validates? |
| Manual "sync now" | User control | Defeats the "it just works" promise |
| On editor blur / window switch | Natural breakpoints | Might miss things |

**Decision:** ✅ **Debounced (5 seconds) + optional validation**

**Rationale:**
- The whole point is "no ceremony" — manual sync defeats that
- On-every-save is too noisy (some people mash Cmd+S constantly)
- 5 seconds feels like a natural "I'm done with this thought" break
- Validation should be **optional** — some users want fast, some want safe
- Default: debounced without validation (speed). Power users can enable "sync only when valid"

**Implementation Notes:**
- Ship debounced first
- Add validation toggle as a setting later
- Validation = configurable (ESLint, TypeScript, custom)

---

## Decision 2: Merge Authority

**Question:** Who runs the merge — client or server?

**Options Considered:**
| Approach | How | Pros | Cons |
|---------|-----|------|------|
| Client-side | Each client runs jj merge locally | Decentralized, fast | Conflicts might differ between clients |
| Server-side | Cloud has authoritative repo | Consistent state | Latency, server load |
| Hybrid | Client tries, server confirms | Best of both? | Complex |

**Decision:** ✅ **Server-side authoritative**

**Rationale:**
- Single source of truth = simpler mental model
- "What did the team do?" has ONE answer
- jj operations are fast anyway
- Avoids split-brain scenarios
- Client just sends changes, server merges and broadcasts result

The latency concern is overblown — we're not doing real-time cursors. A 200ms round-trip for "your changes are now on main" is fine.

**Implementation Notes:**
- Client sends diffs/patches to server
- Server applies via jj, broadcasts result
- Client receives merged state

---

## Decision 3: Offline Mode

**Question:** What happens when user is offline?

**Options Considered:**
| Approach | UX | Complexity |
|---------|-----|------------|
| Require connectivity | Can't use WELDR offline | Very simple |
| Queue changes, sync when online | Works offline, syncs later | Medium |
| Full offline support (local-first) | True offline, merge on reconnect | Hard (essentially CRDT) |

**Decision:** ✅ **Queue changes, sync when online**

**Rationale:**
- "Require connectivity" feels wrong for a dev tool — people code on planes
- But we don't need full local-first (that's where v2 went wrong with Yjs/CRDT)
- Simple queue: save changes locally, sync when connection returns
- If there's a conflict on reconnect, surface it then (not a disaster)

**Key Insight:** This isn't Google Docs. Devs are used to "I was offline, now I need to merge." We just make that merge way easier than git.

**Implementation Notes:**
- Local agent queues changes when offline
- On reconnect: batch send to server
- Server merges, may produce conflicts
- Conflicts surfaced in dashboard

---

## Decision 4: jj Exposure

**Question:** Do users know jj exists? Can they run it directly?

**Options Considered:**
| Approach | UX | Risk |
|---------|-----|------|
| Hide completely | "Magic" — users don't know jj exists | Less control, debugging hard |
| Expose fully | Power users can `jj` directly | Might break WELDR's state |
| Hybrid | WELDR manages, but escape hatch available | Best of both |

**Decision:** ✅ **Hybrid — manage by default, escape hatch available**

**Rationale:**
- Power users will find out anyway (it's on disk)
- Hiding completely makes debugging painful
- But we don't want random users running `jj` and breaking sync
- Solution: WELDR owns `.jj/`, but `weldr jj <command>` lets you run jj commands "safely"

**Analogy:** Docker hides a lot, but you can still `docker exec` when you need to.

**Implementation Notes:**
- Default: jj is invisible, WELDR handles everything
- `weldr jj status`, `weldr jj log`, etc. for power users
- Docs explain: "WELDR uses jj under the hood. You can access it, but let WELDR manage it."

---

## Decision 5: Conflict Handling

**Question:** What happens when there's a real conflict that can't auto-merge?

**Options Considered:**
| Approach | UX | Risk |
|---------|-----|------|
| Block until resolved | Clear forcing function | Bottleneck, annoying |
| Allow working + badge | Flexible, non-blocking | Might forget to resolve |
| Quarantine conflicted files | Surgical isolation | Confusing state |

**Decision:** ✅ **Allow working + prominent badge + periodic nudge**

**Rationale:**
- Blocking is old-school git thinking — "EVERYTHING STOPS"
- jj is designed for conflicts to coexist with work
- A conflict in `auth.ts` shouldn't stop me from working on `dashboard.ts`
- But we need visibility: badge, dashboard, nudges

**jj Insight:** jj conflicts are first-class objects. They propagate. You can keep working and resolve later. We lean into that.

**Implementation Notes:**
- Tray icon shows conflict count
- Dashboard shows conflicts prominently
- Optional: daily digest "you have 3 unresolved conflicts"
- Conflicts don't block other file syncs

---

## Decision 6: Git Interop

**Question:** How does WELDR work with GitHub/GitLab?

**Options Considered:**
| Approach | How | Notes |
|---------|-----|-------|
| jj colocate | jj + git same repo, both work | Recommended by jj docs |
| jj only, export to git | Convert on push | Extra step |
| Pure git (no jj) | Just wrapper around git | Lose all jj benefits |

**Decision:** ✅ **jj colocate (git storage, jj operations)**

**Rationale:**
- Users WILL want to push to GitHub
- jj colocate is designed exactly for this
- jj handles operations, git handles storage/remotes
- `jj git push` just works

**Risk to Watch:** Users doing raw `git commit` — jj can handle it (detects external changes), but might be confusing. May need to document this.

**Implementation Notes:**
- Initialize projects with `jj git init --colocate`
- WELDR handles jj operations
- `weldr push` wraps `jj git push`
- GitHub integration for PRs when needed (escape hatch to traditional flow)

---

## Decision 7: AI Integration

**Question:** How does AI make changes to the shared codebase?

**Options Considered:**
| Approach | How | Pros | Cons |
|---------|-----|------|------|
| AI gets clone on cloud | Edits there, syncs result | Isolated, clean | Merge overhead |
| AI edits via API | No filesystem needed | Fast | Need file APIs |
| AI is another "client" | Same flow as human | Uniform model | Needs local env |

**Decision:** ✅ **AI clone on cloud — AI is just another team member**

**Rationale:**
- Uniform model: AI commits via jj just like humans
- AI doesn't need local env — it runs on our cloud
- AI changes go through same merge pipeline
- This IS the product differentiation — AI as true teammate

**User Flow:**
1. User: "Add validation to form handlers"
2. Cloud spins up AI with project clone
3. AI makes changes, commits via jj
4. jj auto-merges with team's work
5. Team sees notification: "AI finished validation task"
6. Review/accept/revert in dashboard

**Implementation Notes:**
- AI tasks queued in cloud
- Each AI task gets fresh clone (or cached recent state)
- AI commits are marked (author: `weldr-ai` or similar)
- Dashboard shows AI activity separately
- One-click revert for any AI change

---

## Summary Table

| Decision | Choice | Confidence |
|----------|--------|------------|
| Sync trigger | Debounced 5s + optional validation | ✅ High |
| Merge authority | Server-side authoritative | ✅ High |
| Offline mode | Queue + sync on reconnect | ✅ High |
| jj exposure | Hidden + escape hatch | ✅ High |
| Conflict handling | Non-blocking + badge + nudge | ✅ High |
| Git interop | jj colocate | ✅ High |
| AI integration | AI clone on cloud | ✅ High |

---

## Still To Design (Not Decisions, Implementation Details)

These are locked decisions, but need more design work:

1. **Offline queue format** — How exactly do we store queued changes?
2. **Conflict resolution UX** — What does the dashboard UI look like?
3. **Notification strategy** — How to alert without being annoying?
4. **AI task interface** — How do users assign tasks to AI?
5. **Sync protocol** — WebSocket? HTTP polling? Both?

---

## Changelog

| Date | Change |
|------|--------|
| 2026-02-03 | Initial decisions locked in |

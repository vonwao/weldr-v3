# WELDR Architecture — Discussion & Holes to Poke

*Let's stress-test this before building*

---

## Proposed Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                        User's Machine                             │
│                                                                   │
│   ┌─────────────┐     ┌─────────────────────────────────────┐    │
│   │ Any Editor  │     │        WELDR Agent (daemon)          │    │
│   │ (VS Code,   │────▶│                                      │    │
│   │  Cursor,    │     │  - File watcher (fsevents/chokidar)  │    │
│   │  Vim...)    │     │  - jj under the hood                 │    │
│   └─────────────┘     │  - Sync to cloud                     │    │
│                       │  - Receive team changes               │    │
│         │             └──────────────────┬──────────────────┘    │
│         │                                │                        │
│         ▼                                │                        │
│   ┌─────────────┐                        │                        │
│   │  Project    │◀───────────────────────┘                        │
│   │  (git+jj)   │    File changes trigger jj operations           │
│   └─────────────┘                                                 │
│                                                                   │
└──────────────────────────────────────────────────────────────────┘
                                │
                                │ WebSocket / HTTP
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                        WELDR Cloud                                │
│                                                                   │
│   ┌────────────┐  ┌────────────┐  ┌────────────┐                 │
│   │   Sync     │  │   Merge    │  │    AI      │                 │
│   │  Service   │  │  Service   │  │  Service   │                 │
│   │            │  │            │  │            │                 │
│   │ - Receive  │  │ - Auto-    │  │ - Task     │                 │
│   │   changes  │  │   merge    │  │   queue    │                 │
│   │ - Broadcast│  │ - Conflict │  │ - Run AI   │                 │
│   │   to team  │  │   detect   │  │ - Commit   │                 │
│   └────────────┘  └────────────┘  └────────────┘                 │
│                                                                   │
│   ┌─────────────────────────────────────────────────────────┐    │
│   │                    Project State                         │    │
│   │  - jj operation log (history)                            │    │
│   │  - Team member status                                    │    │
│   │  - AI task queue                                         │    │
│   │  - Unresolved conflicts                                  │    │
│   └─────────────────────────────────────────────────────────┘    │
│                                                                   │
└──────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                      Web Dashboard                                │
│                                                                   │
│   - Team activity feed                                           │
│   - AI task status                                               │
│   - Conflict resolution UI                                       │
│   - Project history / rollback                                   │
│                                                                   │
└──────────────────────────────────────────────────────────────────┘
```

---

## Questions & Potential Holes

### 1. Sync Trigger — When do changes sync?

**Options:**
| Trigger | Pros | Cons |
|---------|------|------|
| On every save | Instant sync | Too noisy? Incomplete changes? |
| Debounced (3-5 sec after last change) | Less noise | Still might sync broken code |
| On "valid" state (like weldr-v2) | Only syncs working code | Need validation, adds latency |
| Manual "sync now" | User control | Defeats "just works" promise |
| On editor blur / window switch | Natural breakpoints | Might miss things |

**Leaning toward:** Debounced (3-5 sec) + optional "validate before sync"

**Hole to poke:** What if someone saves every keystroke? Rate limiting?

---

### 2. jj on Cloud — Who runs jj merge?

**Options:**
| Where | How It Works | Pros | Cons |
|-------|--------------|------|------|
| Client-side | Each client runs jj merge locally | Decentralized, fast | Conflicts might differ |
| Server-side | Cloud has authoritative repo, runs jj | Consistent | Latency, server load |
| Hybrid | Client tries merge, server confirms | Best of both? | Complexity |

**Leaning toward:** Server-side authoritative (simpler mental model)

**Hole to poke:** What about offline? Do we queue changes?

---

### 3. Conflict Handling — What IS a conflict?

jj can auto-merge a lot, but sometimes can't. What then?

**Options:**
| Approach | UX | Risk |
|----------|-----|------|
| Block until resolved | Clear, but annoying | Bottleneck |
| Allow working with conflicts | Flexible | Might forget to resolve |
| Quarantine conflicted files | Surgical | Confusing state? |

**Leaning toward:** Allow working + prominent "X conflicts" badge

**Hole to poke:** Can jj conflict markers coexist with editor? Will VS Code freak out?

---

### 4. Git Interop — How does GitHub fit?

Users want to push to GitHub. But we're using jj.

**Options:**
| Approach | How | Notes |
|----------|-----|-------|
| jj colocate | jj + git in same repo | Both work, but careful |
| jj-only, export to git | Convert on push | Extra step |
| Git branches under the hood | jj manages, git stores | What we'd do anyway |

**jj colocate seems right** — jj manages branches, git does storage/push

**Hole to poke:** What if someone does raw `git commit`? Does jj get confused?

---

### 5. AI Agent — How does AI commit?

AI needs to make changes to the shared codebase.

**Options:**
| Approach | How | Pros | Cons |
|----------|-----|------|------|
| AI gets clone on cloud | Edits there, syncs result | Isolated | Merge overhead |
| AI edits directly via API | No filesystem | Fast | Need good APIs |
| AI is just another "client" | Same as human | Uniform | Needs local env? |

**Leaning toward:** AI clone on cloud, commits via jj, auto-merges with humans

**Hole to poke:** What if AI and human edit same file? Who wins?

---

### 6. The "Layer" Problem — What do we build vs use?

| Component | Build or Use? | Options |
|-----------|---------------|---------|
| File watching | Use | chokidar, fsevents |
| Version control | Use | jj |
| Sync protocol | Build | Custom WebSocket? |
| Merge logic | Use | jj |
| Conflict UI | Build | Web app |
| AI integration | Build | Claude API |
| Auth | Use | Clerk, Supabase, etc. |

**Hole to poke:** Is jj stable enough? It's still "young" per their docs.

---

### 7. Privacy & Security

- Code lives on cloud (at least state/history)
- AI sees the code
- Multiple team members have access

**Questions:**
- Self-hosted option needed?
- End-to-end encryption possible?
- How to handle secrets in code?

---

### 8. What Could Kill This?

| Risk | Why It's Bad | Mitigation |
|------|--------------|------------|
| Auto-merge breaks code | Users lose trust | Checkpoints, easy revert |
| Too slow | Feels laggy | Local-first, background sync |
| jj instability | Foundation crumbles | Monitor jj releases, have fallback |
| GitHub ships same thing | Game over | Move fast, niche down |
| Users hate losing git control | Adoption barrier | Git escape hatches |

---

## Decisions We Need to Make

1. **Sync trigger:** Debounced? On save? Validated?
2. **Server vs client merge:** Who's authoritative?
3. **Offline mode:** Support it or require connectivity?
4. **jj exposure:** Hide it completely or let users run jj directly?
5. **MVP scope:** What's the smallest thing that proves value?

---

## MVP Definition (Draft)

**Smallest thing that proves the vision:**

1. Two people, one project, auto-merge works
2. No branches, no manual merge
3. Conflict detection (even if resolution is manual)
4. Basic "who changed what" visibility
5. One-click rollback

**NOT in MVP:**
- AI integration (phase 2)
- Web dashboard (CLI/desktop first?)
- GitHub push (local only first?)

---

## What do you think?

Which holes are the scariest?
Which decisions do you have opinions on?

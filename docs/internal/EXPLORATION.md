# WELDR v3 — Foundation Exploration

*Started: 2026-02-03*

## The Core Problem We're Solving

Teams (humans + AI) collaborating on code without git pain:
- No branch juggling
- No merge conflicts
- No "can you rebase?"
- AI commits like a team member

## Possible Architectures

### Option A: Online IDE (Browser-Based)
**Like:** Replit, CodeSandbox, StackBlitz, Gitpod

**How it works:**
- Code lives in cloud
- Edit in browser
- Execution in cloud (containers or WebContainers)

**Pros:**
- Zero setup for users
- Consistent environment
- Easy to share/demo

**Cons:**
- Latency (everything remote)
- Expensive to run (servers for everyone)
- Can't use local tools/configs
- Users already have VS Code/Cursor they love

**Verdict:** Probably not the right model for teams with existing workflows.

---

### Option B: Desktop App with Cloud Sync
**Like:** Cursor, Windsurf, Zed

**How it works:**
- Local editor (Electron or native)
- Code on local disk
- Cloud handles sync/merge/AI

**Pros:**
- Fast (local files)
- Users keep their setup
- Can use existing tools

**Cons:**
- Need to build/maintain desktop app
- Platform-specific issues
- Harder distribution

**Verdict:** High effort, but good UX.

---

### Option C: VS Code Extension
**Like:** GitLens, Live Share, GitHub Copilot

**How it works:**
- Users keep VS Code
- Extension handles sync/merge/AI
- Backend service for coordination

**Pros:**
- Leverage existing editor
- Users don't change workflow
- Large existing market

**Cons:**
- Limited by VS Code extension API
- Can't control full experience
- Competes with Microsoft's own tools

**Verdict:** Lower effort, but constrained.

---

### Option D: Git Layer / CLI Tool
**Like:** Graphite, GitButler, Jujutsu (jj)

**How it works:**
- Sits on top of git
- Smart merge/rebase automation
- Works with any editor

**Pros:**
- Editor-agnostic
- Integrates with existing git workflows
- Low friction adoption

**Cons:**
- No direct editor integration
- Can't show real-time status easily
- Less "magical" experience

**Verdict:** Interesting for the auto-merge piece specifically.

---

### Option E: Hybrid — Thin Client + Smart Backend
**Like:** (novel approach)

**How it works:**
- Lightweight agent runs locally (watches files)
- Backend handles merge/sync/AI coordination
- Web dashboard for project overview
- Works with ANY editor

**Pros:**
- Editor-agnostic (VS Code, Cursor, Vim, whatever)
- Local file speed
- Smart backend handles complexity
- Web UI for team visibility

**Cons:**
- Still need local agent
- Complexity in sync logic

**Verdict:** Potentially the sweet spot?

---

## Key Questions

1. **Do users edit in browser or locally?**
   - Local seems better (speed, existing tools)

2. **What's the sync primitive?**
   - File-level? Line-level? AST-level?
   - On save? Real-time? Polling?

3. **How does conflict resolution work?**
   - Auto-merge everything possible
   - Flag true conflicts for human
   - But what's the UI for that?

4. **Where does AI run?**
   - Cloud (easier, scales)
   - Local (private, fast)
   - Hybrid

5. **What's the data model?**
   - Git-based (familiar, interop)
   - Custom (more control)
   - Git-compatible but enhanced

---

## Open Source Research (Completed)

---

### GitButler — Deep Dive ✅

**What it is:** Desktop Git client (Tauri/Rust + Svelte) for managing multiple branches simultaneously.

**Key Concepts:**

| Concept | How It Works |
|---------|--------------|
| **Virtual Branches** | Multiple branches coexist in your working directory at once |
| **Layer on top of Git** | Tracks uncommitted changes, knows which diff → which branch |
| **No context switching** | Don't "checkout" branches, just apply/unapply them |
| **Flexible organization** | Move changes between branches anytime |

**Relevance to WELDR:**
- ✅ "Layer on top of Git" idea — we could do similar
- ✅ Tracking changes before commit — useful for sync
- ❌ Solves different problem (one dev, multiple branches) vs ours (multiple devs, one main)

---

### Jujutsu (jj) — Deep Dive ✅

**What it is:** Git-compatible VCS from Google. CLI tool (`jj`), uses Git repos as storage.

**Key Concepts:**

| Concept | How It Works |
|---------|--------------|
| **Working-copy-as-a-commit** | Every change is automatically a commit, amended continuously |
| **Conflicts are first-class** | Not just text diffs — actual objects that propagate |
| **Automatic rebase** | Modify a commit → all descendants auto-rebase |
| **Conflict resolution propagates** | Fix conflict once → propagates to all descendants |
| **Operation log + undo** | Every operation recorded, easy undo |
| **Git-compatible** | Uses Git for storage, works with GitHub |

**Relevance to WELDR:**
- ✅ **Auto-rebase is exactly what we want** — changes merge automatically
- ✅ **Conflicts as first-class** — can detect & surface real conflicts
- ✅ **Conflict propagation** — fix once, done everywhere
- ✅ **Operation log** — perfect for our checkpoint/undo needs
- ✅ **Git-compatible** — users keep their GitHub workflow
- 🤔 **Could we use jj under the hood?** — interesting possibility

---

### Potential Architecture: WELDR on top of Jujutsu

```
┌─────────────────────────────────────────────────────┐
│              User's Editor (any)                     │
└─────────────────────┬───────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────┐
│           WELDR Agent (local daemon)                 │
│                                                      │
│   - Watches file changes                             │
│   - Calls jj under the hood                          │
│   - Syncs with WELDR Cloud                           │
└─────────────────────┬───────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────┐
│              WELDR Cloud                             │
│                                                      │
│   - Coordinates between team members                 │
│   - Triggers jj auto-rebase on conflicts             │
│   - AI agents commit via jj                          │
│   - Surfaces unresolvable conflicts to UI            │
└─────────────────────────────────────────────────────┘
```

**Why this could work:**
- jj handles the hard merge/rebase logic
- We add the "team sync" layer on top
- Git-compatible = works with GitHub
- Operation log = our checkpoint history

---

### Still to Research
- **Aider** — How do they handle AI commits to git?
- **Sapling** — Meta's approach (similar to jj)

---

## Strawman Architecture (Option E)

```
┌─────────────────────────────────────────────────────────┐
│                     User's Machine                       │
│                                                          │
│   ┌──────────────┐     ┌──────────────────────────┐     │
│   │  Any Editor  │────▶│   WELDR Agent (daemon)    │     │
│   │  (VS Code,   │     │   - Watches file changes  │     │
│   │   Cursor,    │     │   - Syncs to cloud        │     │
│   │   Vim...)    │     │   - Receives team changes │     │
│   └──────────────┘     └────────────┬─────────────┘     │
│                                      │                   │
└──────────────────────────────────────┼───────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────┐
│                    WELDR Cloud                          │
│                                                          │
│   ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│   │  Sync Engine │  │  Auto-Merge  │  │  AI Agents   │  │
│   │  (conflict   │  │  (AST-aware  │  │  (Claude,    │  │
│   │   detection) │  │   resolution)│  │   workers)   │  │
│   └──────────────┘  └──────────────┘  └──────────────┘  │
│                                                          │
│   ┌──────────────────────────────────────────────────┐  │
│   │            Project State / History                │  │
│   │         (checkpoints, who changed what)           │  │
│   └──────────────────────────────────────────────────┘  │
│                                                          │
└─────────────────────────────────────────────────────────┘
                          │
                          ▼
┌─────────────────────────────────────────────────────────┐
│                   Web Dashboard                          │
│                                                          │
│   - Project overview                                     │
│   - Team activity                                        │
│   - AI task status                                       │
│   - Conflict resolution UI                               │
│   - History / rollback                                   │
│                                                          │
└─────────────────────────────────────────────────────────┘
```

---

## Discussion Notes

*(Add notes from conversations here)*

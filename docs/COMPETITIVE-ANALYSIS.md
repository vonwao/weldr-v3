# WELDR — Competitive Analysis

*What exists, what's missing, where's the gap?*

---

## Landscape Overview

```
                    SINGLE USER ◄──────────────────────► TEAM
                         │                                  │
         ┌───────────────┼──────────────────────────────────┼───────────────┐
         │               │                                  │               │
    AI   │   Cursor      │                                  │   ???         │
 FOCUSED │   Windsurf    │                                  │   (WELDR?)    │
         │   Copilot     │                                  │               │
         │               │                                  │               │
         ├───────────────┼──────────────────────────────────┼───────────────┤
         │               │                                  │               │
   GIT   │   GitButler   │                                  │   GitHub      │
 FOCUSED │   jj          │                                  │   GitLab      │
         │   Sapling     │                                  │   Graphite    │
         │               │                                  │               │
         ├───────────────┼──────────────────────────────────┼───────────────┤
         │               │                                  │               │
   IDE   │   VS Code     │                                  │   Replit      │
 FOCUSED │   JetBrains   │                                  │   CodeSandbox │
         │               │                                  │               │
         └───────────────┴──────────────────────────────────┴───────────────┘
```

**The gap:** Team + AI focused tools don't exist.

---

## Detailed Comparison

### AI Coding Tools

| Tool | Single/Team | AI Integration | Git Pain Solved? | Notes |
|------|-------------|----------------|------------------|-------|
| **Cursor** | Single | ✅ Excellent | ❌ No | Best AI coding UX, but still git |
| **Windsurf** | Single | ✅ Good | ❌ No | Cascade is interesting |
| **Copilot** | Single | ✅ Good | ❌ No | Inline suggestions only |
| **Aider** | Single | ✅ Good | Partial | AI commits directly to git |
| **OpenHands** | Single | ✅ Autonomous | ❌ No | Full agent, but no team aspect |

**Missing:** None of these help teams work together with AI.

---

### Git Tools

| Tool | Single/Team | AI Integration | Git Pain Solved? | Notes |
|------|-------------|----------------|------------------|-------|
| **GitButler** | Single | ❌ Basic | ✅ Partial | Virtual branches reduce switching |
| **Jujutsu** | Single | ❌ No | ✅ Yes | Auto-rebase, conflict propagation |
| **Sapling** | Team | ❌ No | ✅ Partial | Stacked diffs, better UX |
| **Graphite** | Team | ❌ No | ✅ Partial | Stacked PRs, but still PRs |
| **GitHub** | Team | ❌ Copilot is separate | ❌ No | The source of the pain |

**Missing:** AI integration + true auto-merge for teams.

---

### Collaborative IDEs

| Tool | Single/Team | AI Integration | Git Pain Solved? | Notes |
|------|-------------|----------------|------------------|-------|
| **Replit** | Team | ✅ Agent | ❌ Has git underneath | Browser-based, still has branches |
| **CodeSandbox** | Team | ❌ Basic | ❌ No | Browser-based, limited |
| **StackBlitz** | Single | ❌ No | ❌ No | Browser-based WebContainers |
| **Gitpod** | Team | ❌ Basic | ❌ No | Cloud dev environments |

**Missing:** These are browser IDEs. Users want their own editor.

---

## What's Actually Missing?

### 1. Team-wide AI Collaboration
Today: AI helps *me*. 
Missing: AI helps *us*.

- AI should commit to shared codebase
- Team should see AI's work without PR overhead
- AI changes should auto-merge with human changes

### 2. True Auto-Merge for Teams
Today: Git merge conflicts are manual.
Missing: Automatic resolution that actually works.

- jj has this for single user, but not for teams
- Need: jj-style auto-merge + cloud sync

### 3. Editor-Agnostic Collaboration
Today: Use Replit (browser) or Live Share (VS Code only).
Missing: Collaborate from any editor.

- Users love their editor (Cursor, VS Code, Vim)
- Don't want to switch to browser IDE
- Need: Local editing with cloud merge

### 4. Async-First, Not Real-Time
Today: Live Share = real-time, one driver.
Missing: Async collaboration like Google Docs for code.

- Don't need to see cursors
- Need to see merged results
- Conflicts flagged, not blocking

---

## WELDR's Unique Position

```
┌─────────────────────────────────────────────────────────────┐
│                                                              │
│   "Team + AI collaboration with automatic branch merging"   │
│                                                              │
│   ┌─────────────┐ ┌─────────────┐ ┌─────────────┐           │
│   │ Any Editor  │ │ Auto-Merge  │ │ AI Teammate │           │
│   │ (local)     │ │ (jj-style)  │ │ (commits)   │           │
│   └─────────────┘ └─────────────┘ └─────────────┘           │
│                                                              │
│   ┌─────────────────────────────────────────────────────┐   │
│   │              No Branches. No PRs. No Pain.          │   │
│   └─────────────────────────────────────────────────────┘   │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

**Competitors solve pieces:**
- Cursor = great AI, no team
- jj = great merge, no team sync
- GitHub = team, but all the pain

**WELDR = the intersection that doesn't exist yet.**

---

## Risks & Considerations

| Risk | Mitigation |
|------|------------|
| "Auto-merge will break things" | Checkpoints + easy revert |
| "I need branches sometimes" | Optional, hidden branches |
| "Won't work for large teams" | Start with small teams (2-5) |
| "AI will mess things up" | AI changes = checkpoint, easy rollback |
| "Security/privacy concerns" | Self-hosted option later |

---

## Positioning Statement

**For** small dev teams (2-5 people) working with AI
**Who** are tired of git branch/merge/PR ceremony
**WELDR is** a local agent + cloud sync tool
**That** lets teams and AI collaborate on main without conflicts
**Unlike** GitHub (PR overhead) or Replit (browser IDE), 
**WELDR** works with your existing editor and auto-merges everything.

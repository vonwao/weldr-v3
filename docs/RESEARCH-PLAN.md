# WELDR v3 — Research Plan

*Created: 2026-02-03*

## Research Sprint

### Phase 1: Understand the Landscape ✅
- [x] **1.1** Deep dive: GitButler — virtual branches, how auto-merge works
- [x] **1.2** Deep dive: Jujutsu (jj) — conflict handling, merge algorithm
- [ ] **1.3** Scan: Sapling, Graphite, other git alternatives
- [x] **1.4** Competitive analysis: what's missing in existing tools?

### Phase 2: Define the Experience ✅
- [x] **2.1** User journey: "A day with WELDR" — solo dev
- [x] **2.2** User journey: "A day with WELDR" — team of 3
- [x] **2.3** User journey: "A day with WELDR" — with AI teammate
- [x] **2.4** Key moments: where does WELDR feel magical?

### Phase 3: Prototype
- [ ] **3.1** Spike: simple file watcher daemon (Node/Rust?)
- [ ] **3.2** Spike: sync mechanism (what triggers sync?)
- [ ] **3.3** Spike: auto-merge prototype (can we use jj/GitButler under the hood?)
- [ ] **3.4** Spike: minimal web dashboard

### Phase 4: Decide & Build
- [ ] **4.1** Architecture decision document
- [ ] **4.2** MVP scope definition
- [ ] **4.3** Start building

---

## Current Status

**Completed:** Phase 1 (mostly) + Phase 2

**Docs created:**
- `EXPLORATION.md` — Architecture options + jj/GitButler research
- `USER-JOURNEYS.md` — Day-in-the-life scenarios
- `COMPETITIVE-ANALYSIS.md` — Market gaps

**Next:** Phase 3 — Prototyping

---

## Key Findings

### jj (Jujutsu) is the Foundation
- Auto-rebase + conflict propagation = exactly what we need
- Git-compatible = works with GitHub
- Operation log = our checkpoint history
- **Recommendation: Build WELDR on top of jj**

### The Gap in the Market
- Team + AI collaboration doesn't exist
- Everyone is either: single-user AI (Cursor) or team git pain (GitHub)
- WELDR = the intersection

### Architecture Direction
- Local agent (watches files, runs jj)
- Cloud sync (coordinates team, handles AI)
- Web dashboard (team visibility, conflicts, AI tasks)
- Works with any editor

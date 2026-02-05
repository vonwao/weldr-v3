# M10 Comparison: Lite vs Full Cloud Service

*Decision document — 2026-02-04*

## Executive Summary

| Dimension | M10 Lite | Full Cloud Service |
|-----------|----------|-------------------|
| **Goal** | "We can collaborate" | "Anyone can sign up" |
| **Users** | You + friends/team | Public SaaS |
| **Time to build** | ~1 week | ~2-6 months |
| **Ops burden** | Low (single server) | High (SaaS infra) |
| **Revenue potential** | None | Yes |

---

## Detailed Comparison

### 1. Architecture

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Deployment model** | Single instance (Fly.io, Railway, VPS) | Multi-region, load-balanced |
| **Database** | SQLite (single file) | Postgres with replicas |
| **WebSocket handling** | Single process | Distributed (Redis pub/sub for cross-instance) |
| **Server-side jj** | Runs on same box | Separate worker pool |
| **Scaling ceiling** | ~50-100 concurrent users | Thousands+ |
| **Failure mode** | Server down = nobody syncs | Graceful degradation, failover |

**Lite tradeoff:** Simple, but if the server dies, everyone is offline until it's back.

**Full tradeoff:** Complex infrastructure, but resilient.

---

### 2. Authentication & Users

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Auth method** | API keys (manual generation) | OAuth (GitHub, Google, email magic link) |
| **User accounts** | Config file or env vars | Database with profiles |
| **Password reset** | N/A (no passwords) | Email flow, security questions |
| **Team management** | Hardcoded or honor system | Invitations, roles, permissions |
| **Onboarding** | "Here's your API key" | Sign up flow, welcome emails |
| **Session management** | Simple token validation | JWT + refresh tokens, device tracking |
| **MFA/2FA** | None | Recommended for enterprise |

**Lite tradeoff:** You manually give API keys to collaborators. Works for 2-5 trusted people.

**Full tradeoff:** Proper user system is a whole subsystem (~2-4 weeks alone).

---

### 3. Data & Persistence

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Storage** | SQLite file | Postgres + blob storage (S3) |
| **Backups** | Manual or cron job | Automated, point-in-time recovery |
| **Data model** | Projects + changes (flat) | Users → Teams → Projects → Changes (relational) |
| **Change history** | Keep last N changes | Full audit log, retention policies |
| **Data export** | Manual SQLite dump | Self-serve export, GDPR compliance |
| **Encryption at rest** | Disk encryption (OS level) | Database + blob encryption |
| **Multi-tenancy** | Single tenant (one team) | Full isolation between customers |

**Lite tradeoff:** SQLite is surprisingly capable. Good for GBs of data, single-writer.

**Full tradeoff:** Postgres is mandatory once you have multiple customers with isolation needs.

---

### 4. Project & Repository Management

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Create project** | CLI: `weldr project create` or config file | Web UI + CLI |
| **Project settings** | Edit config file | UI: debounce time, ignore patterns, etc. |
| **Collaborator access** | Share API key or add to config | Invite by email, permission levels |
| **Project deletion** | Manual cleanup | Soft delete, grace period, data retention |
| **Git remote linking** | Manual | Auto-detect, GitHub/GitLab integration |

**Lite tradeoff:** Manual project setup is fine when you have 3 projects.

**Full tradeoff:** UI is essential when users expect self-service.

---

### 5. Sync & Conflict Handling

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Sync protocol** | Same (WebSocket) | Same (WebSocket) |
| **Conflict detection** | Same (jj-based) | Same (jj-based) |
| **Conflict resolution** | CLI only (`jj resolve`) | CLI + Web UI |
| **Offline queue** | Same (client-side) | Same + server-side persistence |
| **Merge authority** | Server-side jj | Server-side jj (same) |

**Key insight:** The sync protocol is the same. The difference is UX and operational maturity.

---

### 6. Operations & Monitoring

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Deployment** | `fly deploy` or `docker-compose up` | CI/CD pipeline, staging → prod |
| **Monitoring** | Basic health check | Prometheus, Grafana, alerting |
| **Logging** | stdout, maybe file | Structured logs, log aggregation (Datadog, etc.) |
| **Error tracking** | Check logs manually | Sentry, PagerDuty |
| **Uptime** | Best effort | SLA (99.9%+) |
| **Updates** | Pull and restart | Blue-green deployments, rollback |
| **Cost** | ~$5-20/month | $200-2000+/month |

**Lite tradeoff:** You're the ops team. If it breaks at 2am, you fix it.

**Full tradeoff:** Proper ops is expensive but necessary for paying customers.

---

### 7. Security

| Aspect | M10 Lite | Full Cloud Service |
|--------|----------|-------------------|
| **Transport** | TLS (Let's Encrypt) | TLS + certificate management |
| **Auth tokens** | Long-lived API keys | Short-lived JWT + refresh |
| **Rate limiting** | None or basic | Per-user, per-IP, adaptive |
| **Input validation** | Basic | Thorough, fuzz-tested |
| **Audit logging** | None | Who did what, when |
| **Vulnerability scanning** | Manual | CI/CD integration |
| **Penetration testing** | None | Annual or continuous |
| **SOC2/compliance** | N/A | Required for enterprise sales |

**Lite tradeoff:** Acceptable for trusted collaborators, not for public access.

**Full tradeoff:** Security is non-negotiable for a real product, but it's expensive.

---

### 8. Features Comparison

| Feature | M10 Lite | Full Cloud Service |
|---------|----------|-------------------|
| Real-time sync | ✅ | ✅ |
| Offline support | ✅ | ✅ |
| Auto-commit | ✅ | ✅ |
| Conflict detection | ✅ | ✅ |
| Conflict resolution UI | ❌ (CLI only) | ✅ Web UI |
| Team presence ("Alice is editing...") | ❌ | ✅ |
| Activity feed | ❌ | ✅ |
| Project dashboard | ❌ | ✅ |
| AI integration | ❌ (future) | ✅ (M12) |
| GitHub/GitLab sync | ❌ Manual | ✅ Automated |
| Mobile app | ❌ | Maybe |
| Notifications | ❌ | ✅ Email, Slack, etc. |
| Analytics | ❌ | ✅ Usage, trends |
| Billing | ❌ | ✅ Stripe integration |

---

### 9. Development Effort

| Component | M10 Lite | Full Cloud Service |
|-----------|----------|-------------------|
| **Persistence layer** | 2-3 tasks (~1 day) | 1-2 weeks |
| **Auth system** | 1 task (~2 hours) | 2-4 weeks |
| **Project management** | 1-2 tasks (~1 day) | 1-2 weeks |
| **Web dashboard** | ❌ Skip | 3-6 weeks |
| **Billing** | ❌ Skip | 2-3 weeks |
| **Ops setup** | 1 task (~2 hours) | 1-2 weeks |
| **Security hardening** | Basic (~1 day) | 2-4 weeks |
| **Documentation** | Update existing | Full docs site |
| **Total estimate** | **~1 week** | **~3-6 months** |

---

### 10. Who Is Each For?

| Audience | M10 Lite | Full Cloud Service |
|----------|----------|-------------------|
| You + 1 collaborator | ✅ Perfect | Overkill |
| Small trusted team (3-5) | ✅ Good | Overkill |
| Open source project | ⚠️ Maybe (self-host) | ✅ Better |
| Startup team | ⚠️ Acceptable | ✅ Better |
| Enterprise | ❌ No | ✅ Required |
| Public SaaS customers | ❌ No | ✅ Required |

---

### 11. Migration Path

**Can you start with Lite and migrate to Full?**

| Aspect | Migration difficulty |
|--------|---------------------|
| SQLite → Postgres | 🟡 Medium (schema migration, data export/import) |
| API keys → OAuth | 🟡 Medium (new auth system, existing keys deprecated) |
| Single server → distributed | 🔴 Hard (WebSocket state, Redis pub/sub) |
| Add dashboard | 🟢 Easy (additive) |
| Add billing | 🟢 Easy (additive) |

**Verdict:** Lite is not a trap. Core sync protocol is the same. You'd rewrite ops/auth, but that's expected.

---

## Recommendation Matrix

| If you want... | Choose |
|----------------|--------|
| Start using weldr this week | **Lite** |
| Validate the concept with real usage | **Lite** |
| Collaborate with 2-5 trusted people | **Lite** |
| Learn what features matter before building | **Lite** |
| Launch a product to the public | **Full** |
| Charge money | **Full** |
| Enterprise sales | **Full** |
| Never think about ops | **Full** (or hosted Lite) |

---

## M10 Lite: Proposed Scope

If we go Lite, here's what we'd build:

### Tasks

| Task | Description | Effort |
|------|-------------|--------|
| T23 | SQLite persistence for changes | ~2 hours |
| T24 | SQLite persistence for project state | ~2 hours |
| T25 | API key auth (env var or config file) | ~1 hour |
| T26 | `weldr server` CLI command | ~1 hour |
| T27 | Deploy to Fly.io with Dockerfile | ~2 hours |
| T28 | Update docs for self-hosted setup | ~1 hour |

**Total:** ~1-2 days of focused work

### What You'd Have

```bash
# On your server (or Fly.io)
weldr server --port 8080

# On your laptop
weldr init
weldr config set sync.url wss://your-server.fly.dev
weldr config set sync.token your-api-key
weldr daemon

# On collaborator's laptop
weldr init
weldr config set sync.url wss://your-server.fly.dev
weldr config set sync.token their-api-key
weldr daemon

# Both see each other's changes in real-time ✨
```

---

## Decision

**Which path?**

- [ ] M10 Lite — Ship fast, validate with real usage
- [ ] M10 Full — Build proper SaaS from the start
- [ ] Hybrid — Lite now, plan Full architecture

*Your call.*

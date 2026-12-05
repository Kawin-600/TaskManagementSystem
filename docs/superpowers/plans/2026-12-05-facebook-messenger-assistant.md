# Facebook Messenger Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** 1:1 Messenger chat with the team Page answers from the asker's visible tasks.
**Spec:** docs/superpowers/specs/2026-12-05-facebook-messenger-assistant-design.md

## Review Focus
1. A forged POST (bad or missing signature) never links an account or reaches the AI.
2. An expired, reused or unknown ref links nothing. A PSID linked to two TaskFlow users is ignored.
3. Echoes (`is_echo`) never trigger a reply loop.
4. The page token never appears in logs, errors or browser responses.
5. Answers over 2000 characters arrive complete, in order.

### Task 1: personalContext.ts (refactor). The LINE tests stay green.
### Task 2: facebookAssistant.ts
Tests cover verify GET, signature reject, linking via referral and via postback.referral, expired code, answer via AI with visible tasks only, unlinked reply, echo ignored, chunking, and settings status/connect/clear.
### Task 3: wiring (index.ts), settings card, README and .env.example
### Task 4: the final review and fix pass

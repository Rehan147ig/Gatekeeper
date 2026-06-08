# 🛡️ Gatekeeper

**Gatekeeper** is a high-performance API proxy and circuit breaker that sits between your AI Agents (LangChain, OpenClaw, AutoGPT) and the OpenAI API. 

It is designed to protect your API keys from infinite loops, runaway costs, and unauthorized leaks at runtime.

## 🚀 Features (MVP)

- **Infinite Loop Detection:** Automatically intercepts requests if an agent gets trapped in a loop (e.g., calling the same tool 5+ times consecutively), killing the request before it reaches OpenAI.
- **Token Velocity Rate Limiting:** Enforces strict requests-per-minute limits per agent session using a high-speed Redis token bucket.
- **Anomaly Logging:** Logs the exact payload, timestamp, and reason for every blocked request so you can debug your agents.
- **1-Line Integration:** Works with any OpenAI-compatible SDK. Just change your `baseURL` to the proxy endpoint.

## 🛠️ Stack

- Node.js & Express (Proxy engine)
- PostgreSQL / Prisma (Secure API Key storage & anomaly logging)
- Redis (High-speed rate limiter)

## 📦 Local Setup

1. Clone the repository
2. Run `npm install`
3. Copy `.env.example` to `.env` and set your credentials
4. Start Redis and Postgres (`docker-compose up -d`)
5. Push the Prisma schema (`npx prisma db push`)
6. Run the server (`npm run dev` or `npx ts-node src/server.ts`)

---
*Built to bring enterprise-grade cost governance and runtime protection to the open-source AI ecosystem.*

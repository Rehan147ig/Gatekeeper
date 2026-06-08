import express, { Request, Response, NextFunction } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import Redis from 'ioredis';
import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const port = process.env.PORT || 3005;
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL
    }
  }
});

// In order to inspect the body before proxying, we need to parse it
app.use(express.json());

// 1. Authentication Middleware
const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const apiKey = authHeader.split(' ')[1];
  const validKey = await prisma.apiKey.findUnique({ where: { key: apiKey } });
  
  if (!validKey || !validKey.isActive) {
    return res.status(403).json({ error: 'Invalid or inactive API Key' });
  }
  
  // Attach key info to request
  (req as any).apiKeyId = validKey.id;
  next();
};

// 2. Velocity Limit & Loop Detection Middleware
const circuitBreaker = async (req: Request, res: Response, next: NextFunction) => {
  const apiKeyId = (req as any).apiKeyId;
  const agentSession = req.headers['x-agent-session'] as string || 'default-session';
  
  // A. Velocity Limiting (Token Bucket per minute)
  const redisKey = `rate_limit:${apiKeyId}:${agentSession}`;
  const currentRequests = await redis.incr(redisKey);
  
  if (currentRequests === 1) {
    await redis.expire(redisKey, 60); // Reset every 60 seconds
  }

  if (currentRequests > 50) { // Limit: 50 requests per minute
    await logAnomaly(apiKeyId, agentSession, 'Rate limit exceeded (>50 req/min)', req.body);
    return res.status(429).json({ error: 'Circuit Breaker Tripped: Token velocity too high. Agent blocked to prevent runaway costs.' });
  }

  // B. Infinite Loop Detection
  if (req.body && req.body.messages && Array.isArray(req.body.messages)) {
    const messages = req.body.messages;
    const toolCalls = messages.filter((m: any) => m.role === 'assistant' && m.tool_calls);
    
    // Simple heuristic: If the last 5 messages contain identical tool calls, it's a loop.
    if (toolCalls.length >= 5) {
      const recentTools = toolCalls.slice(-5);
      const isLoop = recentTools.every((t: any) => JSON.stringify(t.tool_calls) === JSON.stringify(recentTools[0].tool_calls));
      
      if (isLoop) {
        await logAnomaly(apiKeyId, agentSession, 'Infinite Tool Loop detected', req.body);
        return res.status(400).json({ error: 'Circuit Breaker Tripped: Infinite loop detected. Agent is repeatedly calling the exact same tools.' });
      }
    }
  }

  next();
};

async function logAnomaly(apiKeyId: string, agentSession: string, reason: string, payload: any) {
  try {
    await prisma.anomalyLog.create({
      data: {
        apiKeyId,
        agentSession,
        reason,
        requestPayload: JSON.stringify(payload)
      }
    });
    console.error(`[ANOMALY BLOCKED] ${reason} - Session: ${agentSession}`);
  } catch (err) {
    console.error('Failed to log anomaly', err);
  }
}

import axios from 'axios';

// 3. The Proxy
app.post('/v1/chat/completions', authenticate, circuitBreaker, async (req: Request, res: Response) => {
  try {
    // If you don't have a real OpenAI key, we can simulate the response for the MVP test!
    if (process.env.OPENAI_API_KEY === 'sk-fake-for-now') {
      return res.status(200).json({
        id: 'chatcmpl-fake',
        object: 'chat.completion',
        created: Date.now(),
        model: 'gpt-3.5-turbo',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Simulation successful!' },
          finish_reason: 'stop'
        }]
      });
    }

    const openaiRes = await axios.post('https://api.openai.com/v1/chat/completions', req.body, {
      headers: {
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      responseType: 'stream'
    });
    openaiRes.data.pipe(res);
  } catch (err: any) {
    if (err.response) {
      res.status(err.response.status).send(err.response.data);
    } else {
      res.status(500).json({ error: 'Proxy error' });
    }
  }
});

app.listen(port, () => {
  console.log(`🛡️ Agent Circuit Breaker proxy running on port ${port}`);
});

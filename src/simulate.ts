import { PrismaClient } from '@prisma/client';
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL
    }
  }
});

async function main() {
  console.log('--- Initializing Simulation ---');
  
  // 1. Create a fake org and API key
  const org = await prisma.organization.create({
    data: { name: 'Test Org' }
  });
  
  const apiKey = await prisma.apiKey.create({
    data: {
      key: 'test_key_' + Date.now(),
      organizationId: org.id
    }
  });

  console.log(`✅ Created API Key: ${apiKey.key}`);

  const axiosInstance = axios.create({
    baseURL: 'http://localhost:3005/v1',
    headers: {
      'Authorization': `Bearer ${apiKey.key}`,
      'x-agent-session': 'sim-session-1'
    },
    validateStatus: () => true // Don't throw on 4xx/5xx
  });

  // 2. Test Normal Request
  console.log('\n--- Testing Normal Request ---');
  const normalRes = await axiosInstance.post('/chat/completions', {
    model: 'gpt-3.5-turbo',
    messages: [{ role: 'user', content: 'Hello' }]
  });
  console.log(`Normal Request Status: ${normalRes.status} (Expected: 200 or 401 from OpenAI if key is invalid, but breaker should pass it)`);

  // 3. Test Infinite Loop Detection
  console.log('\n--- Testing Infinite Loop Detection ---');
  const loopPayload = {
    model: 'gpt-3.5-turbo',
    messages: [
      { role: 'user', content: 'What is the weather?' },
      { role: 'assistant', tool_calls: [{ id: 'call_1', function: { name: 'get_weather' } }] },
      { role: 'assistant', tool_calls: [{ id: 'call_1', function: { name: 'get_weather' } }] },
      { role: 'assistant', tool_calls: [{ id: 'call_1', function: { name: 'get_weather' } }] },
      { role: 'assistant', tool_calls: [{ id: 'call_1', function: { name: 'get_weather' } }] },
      { role: 'assistant', tool_calls: [{ id: 'call_1', function: { name: 'get_weather' } }] }
    ]
  };

  const loopRes = await axiosInstance.post('/chat/completions', loopPayload);
  console.log(`Loop Detection Status: ${loopRes.status}`);
  console.log(`Loop Detection Error: ${loopRes.data.error}`);

  // 4. Test Velocity Limiting
  console.log('\n--- Testing Velocity Limiter ---');
  let rateLimitHit = false;
  for (let i = 0; i < 55; i++) {
    const res = await axiosInstance.post('/chat/completions', {
      model: 'gpt-3.5-turbo',
      messages: [{ role: 'user', content: 'spam' }]
    });
    if (res.status === 429) {
      rateLimitHit = true;
      console.log(`Rate Limiter Status: 429 (Tripped after ${i} requests)`);
      console.log(`Rate Limiter Error: ${res.data.error}`);
      break;
    }
  }

  if (!rateLimitHit) {
    console.log('❌ Rate limiter failed to trip.');
  }

  console.log('\n--- Checking Database Logs ---');
  const logs = await prisma.anomalyLog.findMany({ where: { apiKeyId: apiKey.id } });
  console.log(`Found ${logs.length} anomaly logs in the database.`);
  logs.forEach((log: any) => console.log(`- [${log.reason}]`));

}

main().catch(console.error).finally(() => prisma.$disconnect());

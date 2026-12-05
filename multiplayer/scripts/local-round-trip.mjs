#!/usr/bin/env node
// Local check against `npm run dev` (wrangler dev on 127.0.0.1:8787):
// GET /health, a refused hostile Origin, and a hello -> welcome round trip.
// Usage: node scripts/local-round-trip.mjs [ws://127.0.0.1:8787/room] [http://localhost:5173]

import { request } from 'node:http'

const url = process.argv[2] ?? 'ws://127.0.0.1:8787/room'
const origin = process.argv[3] ?? 'http://localhost:5173'
const httpBase = url.replace(/^ws/, 'http').replace(/\/room$/, '')

function open(target, headers) {
  // Node's built-in (undici) WebSocket accepts extra handshake headers.
  return new WebSocket(target, { headers })
}

function once(socket, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for the room')), timeoutMs)
    socket.addEventListener('message', (event) => {
      clearTimeout(timer)
      resolve(JSON.parse(event.data))
    }, { once: true })
    socket.addEventListener('error', () => {
      clearTimeout(timer)
      reject(new Error('WebSocket error'))
    }, { once: true })
  })
}

const health = await fetch(`${httpBase}/health`).then((response) => response.json())
if (health.ok !== true || typeof health.protocol !== 'number') throw new Error('health check failed')
console.log(`health ok (protocol ${health.protocol})`)

// fetch() forbids Upgrade headers, so probe the handshake with node:http.
const hostileStatus = await new Promise((resolve, reject) => {
  const probe = request(`${httpBase}/room`, {
    headers: {
      connection: 'Upgrade',
      upgrade: 'websocket',
      origin: 'https://evil.example',
      'sec-websocket-version': '13',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    },
  })
  probe.on('response', (response) => {
    response.resume()
    resolve(response.statusCode)
  })
  probe.on('upgrade', (response, socket) => {
    socket.destroy()
    resolve(response.statusCode)
  })
  probe.on('error', reject)
  probe.end()
})
if (hostileStatus !== 403) throw new Error(`hostile origin was not refused (${hostileStatus})`)
console.log('hostile origin refused (403)')

const socket = open(url, { origin })
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', () => reject(new Error('could not open the room')), { once: true })
})
const reply = once(socket)
socket.send(JSON.stringify({ type: 'hello', version: health.protocol }))
const welcome = await reply
if (welcome.type !== 'welcome' || !welcome.id) throw new Error(`expected welcome, got ${welcome.type}`)
console.log(`welcome ok (visitor ${welcome.id}, maxVisitors ${welcome.maxVisitors})`)
const pong = once(socket)
socket.send(JSON.stringify({ type: 'ping', n: 1, t: Date.now() }))
if ((await pong).type !== 'pong') throw new Error('expected pong')
console.log('ping/pong ok')
socket.close(1000, 'done')

// ABOUTME: Always-on headless Node.js daemon for Home Assistant OS driving Twinkly 700 & Tapo L920.
// ABOUTME: Subscribes to HA helper entities over WebSocket and streams 25 fps UDP v3 frames on the LAN.

import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import {
  buildTapoStripEffect,
  buildTwinklyUdpV3Packets,
  encodeRgbwFrameBytes,
  evaluateTreeFrame,
  generateConicalTreeLayout,
  HA_TREE_ENTITIES,
  parseHaStatesToDaemonState,
  parseTwinklyLayout,
  seedGameOfLifeAtCoord,
} from './engine.mjs';

const TWINKLY_DISCOVERY_PORT = 5555;
const TWINKLY_UDP_RT_PORT = 7777;
const TOKEN_REFRESH_MS = 2 * 60 * 60 * 1000; // Refresh every 2h (Twinkly expiry is 4h)

function loadAddonOptions() {
  let fileOpts = {};
  try {
    if (fs.existsSync('/data/options.json')) {
      fileOpts = JSON.parse(fs.readFileSync('/data/options.json', 'utf8'));
    }
  } catch (err) {
    console.warn('[tree-daemon] Could not parse /data/options.json:', err.message);
  }

  const supervisorToken = process.env.SUPERVISOR_TOKEN || '';
  const haBaseHttp = supervisorToken
    ? 'http://supervisor/core/api'
    : (process.env.HA_URL || 'http://homeassistant.local:8123').replace(/\/+$/, '') + '/api';
  const haWsUrl = supervisorToken
    ? 'ws://supervisor/core/websocket'
    : haBaseHttp.replace(/^http/, 'ws').replace(/\/api$/, '/api/websocket');
  const haToken = supervisorToken || process.env.HA_TOKEN || '';

  return {
    twinklyIp: process.env.TWINKLY_IP ?? fileOpts.twinkly_ip ?? '',
    byteOrder: (process.env.BYTE_ORDER ?? fileOpts.byte_order ?? 'WRGB') === 'RGBW' ? 'RGBW' : 'WRGB',
    fps: Math.max(10, Math.min(32, Number(process.env.FPS ?? fileOpts.fps ?? 25))),
    parisEntity: process.env.PARIS_ENTITY ?? fileOpts.paris_entity ?? 'light.paris',
    healthPort: Number(process.env.HEALTH_PORT ?? 8099),
    twinklyPort: Number(process.env.TWINKLY_PORT ?? 80),
    liveCheckMs: Number(process.env.LIVE_CHECK_MS ?? 60_000),
    haBaseHttp,
    haWsUrl,
    haToken,
  };
}

function twinklyHttp(ip, method, path, { headers = {}, body = null, timeoutMs = 4500 } = {}) {
  return new Promise((resolveReq, rejectReq) => {
    const reqHeaders = { ...headers };
    let payloadBuf = null;
    if (body !== null && body !== undefined) {
      payloadBuf = Buffer.isBuffer(body) ? body : Buffer.from(body);
      reqHeaders['Content-Length'] = payloadBuf.length;
    }

    const req = http.request(
      { host: ip, port: config.twinklyPort, path, method, headers: reqHeaders, timeout: timeoutMs },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // Non-JSON payload
          }
          resolveReq({ status: res.statusCode ?? 0, text, json });
        });
      },
    );

    req.on('timeout', () => req.destroy(new Error(`Twinkly timeout (${method} ${path})`)));
    req.on('error', rejectReq);
    if (payloadBuf) req.write(payloadBuf);
    req.end();
  });
}

function discoverTwinklyIp(timeoutMs = 1800) {
  return new Promise((resolveIp) => {
    const sock = dgram.createSocket('udp4');
    let settled = false;
    const finish = (ip) => {
      if (settled) return;
      settled = true;
      try {
        sock.close();
      } catch {
        // Ignore close errors
      }
      resolveIp(ip);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    sock.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    sock.on('message', (msg, rinfo) => {
      if (msg.length >= 6 && msg.subarray(4, 6).toString('ascii') === 'OK') {
        clearTimeout(timer);
        finish(rinfo.address);
      }
    });
    sock.bind(0, () => {
      try {
        sock.setBroadcast(true);
        const probe = Buffer.from('\x01discover', 'ascii');
        sock.send(probe, 0, probe.length, TWINKLY_DISCOVERY_PORT, '255.255.255.255');
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  });
}

async function authenticateTwinkly(ip) {
  const challenge = crypto.randomBytes(32).toString('base64');
  const loginRes = await twinklyHttp(ip, 'POST', '/xled/v1/login', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge }),
  });
  if (!loginRes.json || loginRes.json.code !== 1000 || !loginRes.json.authentication_token) {
    throw new Error(`Twinkly login failed (HTTP ${loginRes.status})`);
  }
  const tokenBase64 = loginRes.json.authentication_token;
  const verifyRes = await twinklyHttp(ip, 'POST', '/xled/v1/verify', {
    headers: { 'Content-Type': 'application/json', 'X-Auth-Token': tokenBase64 },
    body: JSON.stringify({ 'challenge-response': loginRes.json['challenge-response'] }),
  });
  if (!verifyRes.json || verifyRes.json.code !== 1000) {
    throw new Error(`Twinkly verify failed (HTTP ${verifyRes.status})`);
  }
  const rawToken = new Uint8Array(Buffer.from(tokenBase64, 'base64'));
  if (rawToken.length !== 8) {
    throw new Error(`Unexpected raw token length: ${rawToken.length}`);
  }
  return { tokenBase64, rawToken };
}

const config = loadAddonOptions();
if (!config.haToken) {
  console.error('[tree-daemon] Missing HA_TOKEN / SUPERVISOR_TOKEN. Exiting.');
  process.exit(1);
}

const watchedEntitySet = new Set(Object.values(HA_TREE_ENTITIES));
const rawStates = {};
let daemonState = parseHaStatesToDaemonState(rawStates);
let lastFireworkStamp = null;
let initializedStates = false;

let twinklyIp = config.twinklyIp || null;
let twinklySession = null; // { ip, tokenBase64, rawToken, obtainedAtMs }
let leds = generateConicalTreeLayout(700, 42);
let layoutSource = 'synthetic';

let fireworks = [];
let fireworkSeq = 1;
let simTimeSec = 0;
let lastTickMs = Date.now();
let streamingActive = false;
let streamTimer = null;
let liveCheckTimer = null;
let checkingLive = false;

let savedParisState = null;
let lastTapoKey = '';
let tapoSyncTimer = null;

const udpSocket = dgram.createSocket('udp4');
udpSocket.on('error', (err) => console.warn('[tree-daemon] UDP error:', err.message));

async function haFetch(path, options = {}) {
  const res = await fetch(`${config.haBaseHttp}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${config.haToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function ensureTwinklyConnected(enterRtMode = true, forceLogin = false) {
  if (!twinklyIp) {
    twinklyIp = await discoverTwinklyIp(2000);
    if (!twinklyIp) throw new Error('Could not discover Twinkly controller on LAN');
    console.log(`[tree-daemon] Discovered Twinkly at ${twinklyIp}`);
  }

  const stale = !twinklySession || Date.now() - twinklySession.obtainedAtMs > TOKEN_REFRESH_MS;
  if (forceLogin || stale) await loginTwinkly();

  if (enterRtMode) await postTwinklyMode('rt');
}

async function loginTwinkly() {
  const auth = await authenticateTwinkly(twinklyIp);
  twinklySession = { ip: twinklyIp, ...auth, obtainedAtMs: Date.now() };
  console.log(`[tree-daemon] Authenticated with Twinkly (${twinklyIp})`);

  try {
    const layoutRes = await twinklyHttp(twinklyIp, 'GET', '/xled/v1/led/layout/full', {
      headers: { 'X-Auth-Token': auth.tokenBase64 },
    });
    if (layoutRes.json && layoutRes.json.code === 1000 && Array.isArray(layoutRes.json.coordinates)) {
      const parsed = parseTwinklyLayout(layoutRes.json);
      if (parsed.length > 0) {
        leds = parsed;
        layoutSource = layoutRes.json.source || '3d';
        console.log(`[tree-daemon] Loaded ${leds.length} LEDs from Twinkly (${layoutSource} scan)`);
      }
    }
  } catch (err) {
    console.warn('[tree-daemon] Layout fetch failed, keeping current map:', err.message);
  }
}

/** Sets the tree's mode. The tree honours only its latest login, so a rejected token logs in again once. */
async function postTwinklyMode(mode) {
  const post = () =>
    twinklyHttp(twinklyIp, 'POST', '/xled/v1/led/mode', {
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-Token': twinklySession.tokenBase64,
      },
      body: JSON.stringify({ mode }),
    });
  let res = await post();
  if (res.json?.code === 1000) return;
  console.warn(`[tree-daemon] Twinkly refused mode=${mode} (HTTP ${res.status}); logging in again`);
  await loginTwinkly();
  res = await post();
  if (res.json?.code !== 1000) throw new Error(`Twinkly refused mode=${mode} (HTTP ${res.status})`);
}

/** While streaming, makes sure the tree is still taking frames, and takes it back if not. */
async function checkTwinklyLive() {
  if (!streamingActive || checkingLive) return;
  checkingLive = true;
  try {
    const res = await twinklyHttp(twinklyIp, 'GET', '/xled/v1/led/mode', {
      headers: { 'X-Auth-Token': twinklySession.tokenBase64 },
    });
    if (res.json?.code === 1000 && res.json.mode === 'rt') return;
    console.warn(`[tree-daemon] Twinkly left real-time mode (${res.json?.mode ?? `HTTP ${res.status}`}); logging in again`);
    await ensureTwinklyConnected(true, true);
  } catch (err) {
    console.warn('[tree-daemon] Twinkly live check failed:', err.message);
  } finally {
    checkingLive = false;
  }
}

async function setTwinklyMode(mode) {
  if (!twinklyIp) return;
  try {
    await ensureTwinklyConnected(false);
    await postTwinklyMode(mode);
    console.log(`[tree-daemon] Twinkly mode -> ${mode}`);
  } catch (err) {
    console.warn(`[tree-daemon] Failed to set Twinkly mode=${mode}:`, err.message);
  }
}

function triggerFirework() {
  const y = 0.28 + Math.random() * 0.56;
  const r = ((1 - y) * 0.65 + 0.06) * (0.55 + Math.random() * 0.45);
  const angle = Math.random() * Math.PI * 2;
  const pos = [Math.cos(angle) * r, y, Math.sin(angle) * r];

  fireworks.push({
    id: fireworkSeq++,
    startTimeSec: simTimeSec,
    targetPos: pos,
    hue: (fireworkSeq * 0.271 + Math.random() * 0.18) % 1,
  });
  if (fireworks.length > 6) fireworks = fireworks.slice(-6);

  if (daemonState.renderParams.scene === 'game_of_life') {
    seedGameOfLifeAtCoord(pos);
  }
  console.log('[tree-daemon] Launched 3D firework burst');
}

async function syncParisNow() {
  if (!config.parisEntity) return;
  const key = `${daemonState.renderParams.scene}|${daemonState.renderParams.palette}|${daemonState.parisBrightnessPct}`;
  if (key === lastTapoKey) return;

  try {
    if (!savedParisState) {
      const res = await haFetch(`/states/${config.parisEntity}`);
      if (res.ok) {
        savedParisState = await res.json();
        console.log(`[tree-daemon] Snapshotted ${config.parisEntity} (state=${savedParisState.state})`);
      }
    }

    const effect = buildTapoStripEffect(
      daemonState.renderParams.scene,
      daemonState.renderParams.palette,
      daemonState.parisBrightnessPct,
    );
    const callRes = await haFetch(`/services/tplink/${effect.service}`, {
      method: 'POST',
      body: JSON.stringify({ entity_id: config.parisEntity, ...effect.data }),
    });
    if (callRes.ok) {
      lastTapoKey = key;
      console.log(`[tree-daemon] Synced ${config.parisEntity}: ${effect.summary}`);
    } else {
      console.warn(`[tree-daemon] Tapo sync HTTP ${callRes.status}`);
    }
  } catch (err) {
    console.warn('[tree-daemon] Tapo sync error:', err.message);
  }
}

async function restoreParisNow() {
  if (!config.parisEntity || !savedParisState) return;
  const snap = savedParisState;
  savedParisState = null;
  lastTapoKey = '';

  try {
    if (snap.state === 'off') {
      await haFetch('/services/light/turn_off', {
        method: 'POST',
        body: JSON.stringify({ entity_id: config.parisEntity }),
      });
    } else {
      const attrs = snap.attributes || {};
      const payload = { entity_id: config.parisEntity };
      if (typeof attrs.brightness === 'number') payload.brightness = attrs.brightness;
      if (attrs.effect && attrs.effect !== 'off' && attrs.effect !== 'Off') {
        payload.effect = attrs.effect;
      } else if (attrs.color_mode === 'color_temp' && attrs.color_temp_kelvin) {
        payload.color_temp_kelvin = attrs.color_temp_kelvin;
      } else if (Array.isArray(attrs.hs_color)) {
        payload.hs_color = attrs.hs_color;
      } else {
        payload.color_temp_kelvin = 2700;
      }
      await haFetch('/services/light/turn_on', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    console.log(`[tree-daemon] Restored ${config.parisEntity} to previous Lounge state`);
  } catch (err) {
    console.warn('[tree-daemon] Restore Paris failed:', err.message);
  }
}

function scheduleParisSync(delayMs = 350) {
  if (tapoSyncTimer) clearTimeout(tapoSyncTimer);
  tapoSyncTimer = setTimeout(() => {
    tapoSyncTimer = null;
    if (daemonState.enabled && daemonState.syncParis) {
      void syncParisNow();
    } else {
      void restoreParisNow();
    }
  }, delayMs);
}

let refreshingToken = false;

function streamTick() {
  if (!streamingActive || !twinklySession) return;

  const nowMs = Date.now();
  const dtSec = Math.min(0.15, (nowMs - lastTickMs) / 1000);
  lastTickMs = nowMs;
  simTimeSec += dtSec;

  if (fireworks.length > 0) {
    fireworks = fireworks.filter((fw) => simTimeSec - fw.startTimeSec <= 2.5);
  }

  const colors = evaluateTreeFrame(leds, simTimeSec, daemonState.renderParams, fireworks);
  const frameBytes = encodeRgbwFrameBytes(colors, config.byteOrder);
  const packets = buildTwinklyUdpV3Packets(frameBytes, twinklySession.rawToken);

  for (const pkt of packets) {
    udpSocket.send(pkt, TWINKLY_UDP_RT_PORT, twinklySession.ip);
  }

  if (!refreshingToken && nowMs - twinklySession.obtainedAtMs > TOKEN_REFRESH_MS) {
    refreshingToken = true;
    ensureTwinklyConnected(true)
      .catch((err) => console.warn('[tree-daemon] Token refresh failed:', err.message))
      .finally(() => {
        refreshingToken = false;
      });
  }
}

async function startStreaming() {
  if (streamingActive) return;
  try {
    // A fresh login on every switch-on, so the tree comes back even if its last login was taken.
    await ensureTwinklyConnected(true, true);
    streamingActive = true;
    lastTickMs = Date.now();
    const intervalMs = Math.max(30, Math.round(1000 / config.fps));
    streamTimer = setInterval(streamTick, intervalMs);
    liveCheckTimer = setInterval(() => void checkTwinklyLive(), config.liveCheckMs);
    console.log(`[tree-daemon] Live UDP v3 stream started @ ${config.fps} fps (${config.byteOrder})`);
  } catch (err) {
    console.error('[tree-daemon] Failed to start Twinkly stream:', err.message);
  }
}

async function stopStreaming(turnOffLights = true) {
  const wasStreaming = streamingActive;
  streamingActive = false;
  if (streamTimer) {
    clearInterval(streamTimer);
    streamTimer = null;
  }
  if (liveCheckTimer) {
    clearInterval(liveCheckTimer);
    liveCheckTimer = null;
  }
  if (wasStreaming && turnOffLights) {
    await setTwinklyMode('off');
  }
}

function applyNewHaStates() {
  const prev = daemonState;
  const next = parseHaStatesToDaemonState(rawStates);
  daemonState = next;

  if (initializedStates && next.fireworkStamp && next.fireworkStamp !== lastFireworkStamp) {
    lastFireworkStamp = next.fireworkStamp;
    if (next.enabled) triggerFirework();
  } else if (!initializedStates) {
    lastFireworkStamp = next.fireworkStamp;
  }

  if (next.enabled && !streamingActive) {
    void startStreaming();
  } else if (!next.enabled && (streamingActive || prev.enabled)) {
    void stopStreaming(true);
  }

  if (next.enabled && next.syncParis) {
    scheduleParisSync(350);
  } else if (savedParisState) {
    scheduleParisSync(50);
  }

  initializedStates = true;
}

function connectHaWebSocket() {
  console.log(`[tree-daemon] Connecting to Home Assistant WS (${config.haWsUrl})...`);
  const ws = new WebSocket(config.haWsUrl);
  let msgId = 1;
  let getStatesId = -1;

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(String(event.data));
    } catch {
      return;
    }

    if (msg.type === 'auth_required') {
      ws.send(JSON.stringify({ type: 'auth', access_token: config.haToken }));
      return;
    }

    if (msg.type === 'auth_ok') {
      console.log('[tree-daemon] Authenticated with Home Assistant WebSocket');
      getStatesId = msgId++;
      ws.send(JSON.stringify({ id: getStatesId, type: 'get_states' }));
      ws.send(JSON.stringify({ id: msgId++, type: 'subscribe_events', event_type: 'state_changed' }));
      return;
    }

    if (msg.type === 'auth_invalid') {
      console.error('[tree-daemon] HA auth rejected:', msg.message);
      return;
    }

    if (msg.type === 'result' && msg.id === getStatesId && Array.isArray(msg.result)) {
      for (const st of msg.result) {
        if (watchedEntitySet.has(st.entity_id)) {
          rawStates[st.entity_id] = st.state;
        }
      }
      applyNewHaStates();
      return;
    }

    if (msg.type === 'event' && msg.event?.event_type === 'state_changed') {
      const entityId = msg.event.data?.entity_id;
      const newState = msg.event.data?.new_state;
      if (entityId && watchedEntitySet.has(entityId) && newState) {
        rawStates[entityId] = newState.state;
        applyNewHaStates();
      }
    }
  });

  // A refused upgrade can fire 'error' with no 'close', so either one schedules the retry.
  let reconnectScheduled = false;
  const scheduleReconnect = () => {
    if (reconnectScheduled) return;
    reconnectScheduled = true;
    console.warn('[tree-daemon] Reconnecting to Home Assistant in 5s...');
    setTimeout(connectHaWebSocket, 5000);
  };

  ws.addEventListener('close', () => {
    console.warn('[tree-daemon] HA WebSocket closed');
    scheduleReconnect();
  });

  ws.addEventListener('error', (err) => {
    console.warn('[tree-daemon] HA WebSocket error:', err.message || 'connection error');
    scheduleReconnect();
  });
}

// Lightweight local health endpoint.
const healthServer = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        ok: true,
        enabled: daemonState.enabled,
        streaming: streamingActive,
        twinklyIp,
        ledCount: leds.length,
        layoutSource,
        scene: daemonState.renderParams.scene,
        palette: daemonState.renderParams.palette,
        brightness: Math.round(daemonState.renderParams.brightness * 100),
        syncParis: daemonState.syncParis,
        fps: config.fps,
      }),
    );
    return;
  }
  res.statusCode = 404;
  res.end('Not found');
});

healthServer.listen(config.healthPort, '0.0.0.0', () => {
  console.log(`[tree-daemon] Health endpoint listening on :${config.healthPort}/health`);
});

async function shutdown(signal) {
  console.log(`[tree-daemon] Received ${signal}, shutting down cleanly...`);
  await stopStreaming(false);
  await restoreParisNow();
  try {
    udpSocket.close();
  } catch {
    // Ignore
  }
  healthServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

connectHaWebSocket();

'use strict';
// A tiny WebSocket server (RFC 6455), so chat needs no extra packages.
// It handles: the handshake, text messages from the browser, ping/pong and close.
const crypto = require('node:crypto');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX = 64 * 1024;

function encode(opcode, payload) {
  const data = Buffer.from(payload);
  let head;
  if (data.length < 126) head = Buffer.from([0x80 | opcode, data.length]);
  else if (data.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(data.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(data.length), 2); }
  return Buffer.concat([head, data]);
}

// Reads as many complete frames as the buffer holds. Returns { frames, rest } or throws on bad input.
function decode(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 2) {
    const b0 = buf[off]; const b1 = buf[off + 1];
    const fin = !!(b0 & 0x80); const opcode = b0 & 0x0f; const masked = !!(b1 & 0x80);
    let len = b1 & 0x7f; let p = off + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (buf.length - p < 8) break; const big = buf.readBigUInt64BE(p); if (big > BigInt(MAX)) throw new Error('too big'); len = Number(big); p += 8; }
    if (len > MAX) throw new Error('too big');
    if (!masked) throw new Error('client frames must be masked');
    if (buf.length - p < 4 + len) break;
    const mask = buf.subarray(p, p + 4); p += 4;
    const payload = Buffer.from(buf.subarray(p, p + len));
    for (let i = 0; i < len; i++) payload[i] ^= mask[i % 4];
    if (!fin) throw new Error('fragmented messages are not supported');
    frames.push({ opcode, payload });
    off = p + len;
  }
  return { frames, rest: buf.subarray(off) };
}

// attach(server, { path, authenticate(url, req) -> user|null, onConnection(conn) })
// conn: { user, send(object), close(), onMessage(fn), onClose(fn) }
function attach(server, { path, authenticate, onConnection }) {
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://localhost');
    const key = req.headers['sec-websocket-key'];
    if (url.pathname !== path || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    const user = authenticate(url, req);
    if (!user) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    let buf = Buffer.alloc(0); let closed = false;
    const handlers = { message: [], close: [] };
    const conn = {
      user,
      send: (obj) => { if (!closed) socket.write(encode(1, JSON.stringify(obj))); },
      close: () => { if (!closed) { closed = true; socket.end(encode(8, Buffer.alloc(0))); } },
      onMessage: (fn) => handlers.message.push(fn),
      onClose: (fn) => handlers.close.push(fn),
    };
    const finish = () => { if (!closed) closed = true; handlers.close.splice(0).forEach((fn) => fn()); };
    socket.on('data', (chunk) => {
      try {
        const r = decode(Buffer.concat([buf, chunk]));
        buf = r.rest;
        for (const f of r.frames) {
          if (f.opcode === 1) handlers.message.forEach((fn) => fn(f.payload.toString()));
          else if (f.opcode === 9) socket.write(encode(10, f.payload));
          else if (f.opcode === 8) { conn.close(); }
        }
      } catch { conn.close(); }
    });
    socket.on('close', finish);
    socket.on('error', finish);
    onConnection(conn);
  });
}
module.exports = { attach, encode, decode };

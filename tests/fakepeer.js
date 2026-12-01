// A stand-in for the public PeerJS signaling server, for tests: OPEN on register, ID-TAKEN, relays OFFER and ANSWER with
// `src` set by the server, EXPIRE for a message to nobody. Like the real 0.peerjs.com (stricter than the published
// peerjs-server) it closes the sender's socket for a LEAVE or a payload that does not look like PeerJS's own.
// connect(url, send, close) returns { message(data), closed() }; the caller wraps it in whatever socket it has.
const shaped = (type, p) => !!p && !!p.sdp && typeof p.sdp.sdp === 'string' && typeof p.sdp.type === 'string' && typeof p.type === 'string' && typeof p.connectionId === 'string'
  && (type === 'ANSWER' || type === 'OFFER' && typeof p.label === 'string' && typeof p.serialization === 'string');
class FakePeerServer {
  constructor() { this.clients = new Map(); this.log = []; this.down = false; this.expireMs = 300; this.taken = 0; }   // taken: refuse that many ids
  connect(url, send, close) {
    const q = new URL(url).searchParams, id = q.get('id');
    const out = o => setImmediate(() => send(typeof o === 'string' ? o : JSON.stringify(o)));
    const c = { id, url, send: out, open: false, beats: 0 };
    if (this.down) setImmediate(close);
    else if (!id || !q.get('token') || q.get('key') !== 'peerjs') { out({ type: 'ERROR', payload: { msg: 'Invalid key provided' } }); setImmediate(close); }
    else if (this.clients.has(id) || this.taken > 0) { this.taken--; out({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }); setImmediate(close); }
    else { c.open = true; this.clients.set(id, c); this.log.push(c); out({ type: 'OPEN' }); }
    return {
      message: data => {
        if (!c.open) return;
        const m = JSON.parse(data);
        if (m.type === 'HEARTBEAT') { c.beats++; return; }
        if (!shaped(m.type, m.payload)) { c.open = false; this.clients.delete(id); setImmediate(close); return; }
        const to = this.clients.get(m.dst);
        if (to) to.send({ type: m.type, src: id, dst: m.dst, payload: m.payload });
        else setTimeout(() => { if (c.open) c.send({ type: 'EXPIRE', src: m.dst, dst: id }); }, this.expireMs).unref();
      },
      closed: () => { c.open = false; if (this.clients.get(id) === c) this.clients.delete(id); },
    };
  }
}
module.exports = { FakePeerServer };

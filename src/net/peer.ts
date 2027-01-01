// Connects two browsers directly. The free PeerJS server only introduces them to each other
// by room code; the match itself goes straight between the players.

import { BufferedConnection, Peer, type DataConnection, type PeerOptions } from 'peerjs';
import { MAX_STATE_TEXT, type Link } from './room';
import { squeezer } from './squeeze';

const PREFIX = 'tabletop-titans-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike
export const CODE_LENGTH = 6;
export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)), (n) => LETTERS[n % LETTERS.length]).join('');

/** For automated tests: ?broker=9000 uses an introduction server on this computer. Only for a page that is served from it. */
const localPort = location.hostname === 'localhost' && Number(new URLSearchParams(location.search).get('broker'));

/**
 * Hands over what arrives as it is. PeerJS's own ways to pack messages must never see what a stranger sends:
 * with a few bytes they can be told to make room for gigabytes. Whichever way the other side asks for, it gets this one.
 */
class Plain extends BufferedConnection {
  readonly serialization = 'raw';
  protected _handleDataMessage({ data }: MessageEvent) { this.emit('data', data); }
  protected _send(data: ArrayBuffer) { this._bufferedSend(data); }
}
const serializers = { raw: Plain, json: Plain, binary: Plain, 'binary-utf8': Plain, default: Plain };
const OPTIONS: PeerOptions = { debug: 0, serializers, ...(localPort && { host: 'localhost', port: localPort, path: '/', secure: false }) };

/** Connections to a room that are still being made, and seconds each may take. More are turned away. */
const MAX_MAKING = 24;
const MAKING_SECONDS = 20;

/** `most` is how long a message that arrives squeezed may be once it is unpacked. Guests have nothing that long to say. */
function linkOf(conn: DataConnection, most = 0): Link {
  const squeeze = squeezer((data) => { if (conn.open) void conn.send(data); }, (text) => link.onMessage(text), most, () => { conn.close(); link.onClose(); });
  const link: Link = {
    send: (text) => squeeze.send(text),
    close: () => conn.close(),
    onMessage: () => {},
    onClose: () => {},
    stats: () => conn.peerConnection.getStats(),
    backlog: () => conn.dataChannel?.bufferedAmount ?? 0,
    saved: squeeze.saved,
  };
  conn.on('data', (d) => squeeze.receive(d));
  conn.on('close', () => link.onClose());
  conn.on('error', () => link.onClose());
  return link;
}

/** Turns away what this game never uses, so that a stranger who knows the code can't fill this computer's memory with it. */
function strict(peer: Peer) {
  peer.on('call', (call) => call.close());
  // PeerJS keeps messages about connections it has never heard of, forever. Ours always come after the connection.
  (peer as unknown as { _storeMessage(): void })._storeMessage = () => {};
  return peer;
}

export interface Hosting { code: string; close(): void }

export function openRoom(onGuest: (link: Link) => void): Promise<Hosting> {
  return new Promise((resolve, reject) => {
    const attempt = (tries: number) => {
      const code = newCode();
      const peer = strict(new Peer(PREFIX + code, OPTIONS));
      let open = false;
      const timer = setTimeout(() => { peer.destroy(); reject(new Error(NO_SERVICE)); }, 15_000);
      peer.on('open', () => {
        if (open) return;
        open = true;
        clearTimeout(timer);
        resolve({ code, close: () => peer.destroy() });
      });
      let making = 0;
      peer.on('connection', (conn) => {
        // The other side names the way to pack messages, and a made-up name brings something that isn't a connection.
        if (!((conn as unknown) instanceof Plain)) return;
        if (making >= MAX_MAKING) return conn.close();
        making++;
        let made = false;
        const settle = () => { if (!made) { made = true; making--; clearTimeout(late); } };
        const late = setTimeout(() => { settle(); conn.close(); }, MAKING_SECONDS * 1000);
        conn.on('close', settle);
        conn.on('error', settle);
        conn.on('open', () => {
          settle();
          if (conn.options.serialization === 'raw') return onGuest(linkOf(conn));
          void conn.send(oldWords(OLD_PAGE));
          setTimeout(() => conn.close(), 3000);
        });
      });
      // Losing the introduction server doesn't touch the match, but nobody new could join.
      peer.on('disconnected', () => { if (open) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); });
      peer.on('error', (e) => {
        if (open) return;
        clearTimeout(timer);
        peer.destroy();
        if (e.type === 'unavailable-id' && tries > 0) attempt(tries - 1);
        else reject(new Error(NO_SERVICE));
      });
    };
    attempt(4);
  });
}

const OLD_PAGE = JSON.stringify({ t: 'no', why: "Your page and the host's are different versions. Both reload and try again" });
/** Up to version 15, pages only understood text packed PeerJS's way. This is how that looks. */
const oldWords = (text: string) => {
  const words = new TextEncoder().encode(text);
  return new Uint8Array([0xd8, words.length >> 8, words.length & 255, ...words]).buffer;
};

const NO_SERVICE = "Couldn't reach the service that connects players. Check your internet connection and try again.";

export function joinRoom(code: string): Promise<Link> {
  return new Promise((resolve, reject) => {
    const peer = strict(new Peer(OPTIONS));
    let done = false;
    const fail = (why: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      peer.destroy();
      reject(new Error(why));
    };
    let introduced = false;
    const timer = setTimeout(() => fail(introduced
      ? "Found the room, but the two networks wouldn't connect directly. Try another network, such as a phone hotspot."
      : NO_SERVICE), 20_000);
    peer.on('open', () => {
      if (done) return;
      introduced = true;
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' });
      conn.on('open', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const link = linkOf(conn, MAX_STATE_TEXT);
        const close = link.close;
        link.close = () => { close(); peer.destroy(); };
        resolve(link);
      });
    });
    peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? `There is no room with the code ${code}` : NO_SERVICE));
  });
}

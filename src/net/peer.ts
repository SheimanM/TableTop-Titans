// Connects two browsers directly. The free PeerJS server only introduces them to each other
// by room code; the match itself goes straight between the players.

import { Peer, type DataConnection, type PeerOptions } from 'peerjs';
import type { Link } from './room';

const PREFIX = 'tabletop-titans-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike
export const CODE_LENGTH = 6;
export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)), (n) => LETTERS[n % LETTERS.length]).join('');

/** For automated tests: ?broker=9000 uses an introduction server on this computer. Only for a page that is served from it. */
const localPort = location.hostname === 'localhost' && Number(new URLSearchParams(location.search).get('broker'));
const OPTIONS: PeerOptions = localPort ? { host: 'localhost', port: localPort, path: '/', secure: false, debug: 0 } : { debug: 0 };

function linkOf(conn: DataConnection): Link {
  const link: Link = {
    send: (text) => { if (conn.open) void conn.send(text); },
    close: () => conn.close(),
    onMessage: () => {},
    onClose: () => {},
    stats: () => conn.peerConnection.getStats(),
    backlog: () => conn.dataChannel?.bufferedAmount ?? 0,
  };
  conn.on('data', (d) => { if (typeof d === 'string') link.onMessage(d); });
  conn.on('close', () => link.onClose());
  conn.on('error', () => link.onClose());
  return link;
}

export interface Hosting { code: string; close(): void }

export function openRoom(onGuest: (link: Link) => void): Promise<Hosting> {
  return new Promise((resolve, reject) => {
    const attempt = (tries: number) => {
      const code = newCode();
      const peer = new Peer(PREFIX + code, OPTIONS);
      let open = false;
      const timer = setTimeout(() => { peer.destroy(); reject(new Error(NO_SERVICE)); }, 15_000);
      peer.on('open', () => {
        if (open) return;
        open = true;
        clearTimeout(timer);
        resolve({ code, close: () => peer.destroy() });
      });
      peer.on('connection', (conn) => conn.on('open', () => onGuest(linkOf(conn))));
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

const NO_SERVICE = "Couldn't reach the service that connects players. Check your internet connection and try again.";

export function joinRoom(code: string): Promise<Link> {
  return new Promise((resolve, reject) => {
    const peer = new Peer(OPTIONS);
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
      const conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const link = linkOf(conn);
        const close = link.close;
        link.close = () => { close(); peer.destroy(); };
        resolve(link);
      });
    });
    peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? `There is no room with the code ${code}` : NO_SERVICE));
  });
}

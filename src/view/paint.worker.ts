import { paintGround } from './paint';

const data = paintGround();
(self as unknown as { postMessage(d: unknown, t: Transferable[]): void }).postMessage(data, [data.buffer]);

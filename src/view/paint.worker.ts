import { paintGround, planGround } from './paint';

const picture = paintGround();
const plan = planGround();
(self as unknown as { postMessage(d: unknown, t: Transferable[]): void }).postMessage({ picture, plan }, [picture.buffer, plan.buffer]);

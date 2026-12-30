import { net } from '@game/shared/config.ts';
import { createServer } from './app.ts';

const port = Number(process.env.PORT ?? net.port);
await createServer().listen(port);
console.log(`game server listening on :${port}`);

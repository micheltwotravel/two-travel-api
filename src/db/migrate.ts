import { loadConfig } from '../config.js';
import { createDb } from './index.js';

const h = await createDb(loadConfig());
await h.migrate();
await h.close();
console.log('Migraciones aplicadas');

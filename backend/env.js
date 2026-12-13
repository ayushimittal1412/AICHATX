import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('./.env', import.meta.url));
const result = dotenv.config({ path: envPath });

if (result.error && result.error.code !== 'ENOENT') {
    throw new Error('Unable to load the backend environment file.');
}

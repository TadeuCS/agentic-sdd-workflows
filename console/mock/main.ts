import { createMockServer } from './app.ts';

const host = process.env.MOCK_HOST ?? '127.0.0.1';
const port = Number(process.env.MOCK_PORT ?? 8080);
createMockServer().listen(port, host, () => console.log(`mock do orquestrador em http://${host}:${port}`));

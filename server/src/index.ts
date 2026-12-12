import zlib from 'node:zlib';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { authRouter } from './routes/auth';
import { syncRouter } from './routes/sync';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

function gzipJsonMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
  if (!acceptEncoding.toLowerCase().includes('gzip')) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const serialized = JSON.stringify(body);
    if (serialized.length < 512 || res.headersSent) {
      return originalJson(body);
    }
    const compressed = zlib.gzipSync(Buffer.from(serialized, 'utf8'));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', String(compressed.length));
    res.end(compressed);
    return res;
  }) as Response['json'];

  next();
}

app.use(cors());
app.use(gzipJsonMiddleware);
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRouter);
app.use('/api/sync', syncRouter);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server error:', err.message);
  res.status(500).json({ message: 'internal server error' });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

export default app;

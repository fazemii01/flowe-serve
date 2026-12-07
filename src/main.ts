import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const corsPatterns = (process.env.CORS_ORIGIN ?? 'http://localhost:8441')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.set('trust proxy', 1);
  app.useBodyParser('json', { limit: '8mb' });
  app.use(cookieParser());
  app.enableCors({
    origin: (requestOrigin, callback) => {
      if (!requestOrigin) {
        callback(null, true);
        return;
      }
      const allowed = corsPatterns.some((pattern) => {
        if (pattern === '*') return true;
        if (pattern.includes('*')) {
          const escaped = pattern
            .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '[a-z0-9-]+');
          return new RegExp(`^${escaped}$`, 'i').test(requestOrigin);
        }
        return pattern.toLowerCase() === requestOrigin.toLowerCase();
      });
      callback(null, allowed);
    },
    credentials: true,
  });
  app.setGlobalPrefix('api');

  await app.listen(process.env.PORT ?? 8442);
}

void bootstrap();

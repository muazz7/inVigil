import 'reflect-metadata';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/error.filter';
import { corsOrigins, loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  // Config is validated before anything else starts. A bad env var must fail
  // here, loudly, and not halfway through an exam.
  const env = loadEnv();

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true, bodyLimit: 2 * 1024 * 1024 }),
    { bufferLogs: true },
  );

  const logger = app.get(Logger);
  app.useLogger(logger);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));
  app.enableShutdownHooks();

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: corsOrigins(env),
    credentials: true,
    exposedHeaders: ['x-request-id'],
  });

  await app.listen({ port: env.API_PORT, host: env.API_HOST });
  logger.log(
    { port: env.API_PORT, env: env.NODE_ENV, runner: env.RUNNER },
    'invigil api listening',
  );
}

void bootstrap();

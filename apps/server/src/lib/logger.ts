import type { FastifyServerOptions } from 'fastify';
import type { Config } from '../config';

/** Fastify/pino logger options. Secret-bearing fields are redacted so they never reach logs. */
export function loggerOptions(config: Config): FastifyServerOptions['logger'] {
  return {
    level: config.LOG_LEVEL,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.token',
        '*.accessToken',
      ],
      censor: '[redacted]',
    },
    serializers: {
      // Strip query strings (sync tickets, signed URLs) from logged URLs.
      req(req: { method: string; url: string }) {
        return { method: req.method, url: req.url.split('?')[0] };
      },
    },
    ...(config.NODE_ENV === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } }
      : {}),
  };
}

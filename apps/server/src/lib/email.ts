import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

/** Sends email through Resend, or prints it to the log when no API key is configured (dev). */
export function createMailer(config: Config, log: FastifyBaseLogger): Mailer {
  const apiKey = config.RESEND_API_KEY;
  if (!apiKey) {
    return {
      async send(message) {
        log.info({ email: message }, `[dev email] to=${message.to} subject="${message.subject}"`);
      },
    };
  }
  return {
    async send(message) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text }),
      });
      if (!res.ok) log.error({ status: res.status }, 'Failed to send email');
    },
  };
}

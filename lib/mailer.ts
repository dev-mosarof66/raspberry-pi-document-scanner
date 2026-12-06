import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

// One transporter per process (route handlers may be bundled separately).
const g = globalThis as typeof globalThis & { __mailer?: Transporter };

function transporter(): Transporter {
  if (g.__mailer) return g.__mailer;
  const user = process.env.NODEMAILER_USER;
  const pass = process.env.NODEMAILER_PASSWORD;
  if (!user || !pass) {
    throw new Error("Email is not configured. Set NODEMAILER_USER and NODEMAILER_PASSWORD in .env.local.");
  }
  // SMTP_HOST overrides the default Gmail transport for other providers.
  g.__mailer = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 465),
        secure: (process.env.SMTP_SECURE ?? "true") !== "false",
        auth: { user, pass },
      })
    : nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  return g.__mailer;
}

export function mailConfigured() {
  return Boolean(process.env.NODEMAILER_USER && process.env.NODEMAILER_PASSWORD);
}

export type MailAttachment = { filename: string; content: Buffer | Uint8Array | string; contentType: string };

export type Mail = {
  to: string[];
  subject: string;
  text: string;
  html: string;
  attachments?: MailAttachment[];
};

/**
 * Sends one email from the app's account. Recipients go in Bcc when there is
 * more than one, so users don't see each other's addresses.
 */
export async function sendMail({ to, subject, text, html, attachments }: Mail) {
  const from = { name: process.env.MAIL_FROM_NAME ?? "Folio Document Scanner", address: process.env.NODEMAILER_USER! };
  const info = await transporter().sendMail({
    from,
    ...(to.length === 1 ? { to } : { to: from, bcc: to }),
    replyTo: process.env.MAIL_REPLY_TO || undefined,
    subject,
    text,
    html,
    attachments: attachments?.map(a => ({ ...a, content: a.content instanceof Uint8Array && !Buffer.isBuffer(a.content) ? Buffer.from(a.content) : a.content })),
  });
  return { messageId: info.messageId, accepted: (info.accepted ?? []).map(String), rejected: (info.rejected ?? []).map(String) };
}

import { describeError } from './text';

const TELEGRAM_TIMEOUT_MS = 10_000;
const TELEGRAM_MAX_LENGTH = 4_000;

/** Delivers one message. `ring` makes the phone sound; without it the message arrives silently. */
export type Sender = (message: { text: string; ring: boolean }) => Promise<void>;

/**
 * Sends through the Telegram Bot API. The bot token sits in the request URL, so no error
 * from here carries the URL: a failure is an HTTP status, a timeout or scrubbed text.
 */
export const createTelegramSender = (credentials: { botToken: string; chatId: string }): Sender => {
  const url = `https://api.telegram.org/bot${credentials.botToken}/sendMessage`;
  return async ({ text, ring }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TELEGRAM_TIMEOUT_MS);
    let response: { ok: boolean; status: number };
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: credentials.chatId, text: text.slice(0, TELEGRAM_MAX_LENGTH), disable_notification: !ring, disable_web_page_preview: true }),
        signal: controller.signal,
      });
    } catch (error) {
      throw new Error(
        controller.signal.aborted
          ? `Telegram did not answer within ${TELEGRAM_TIMEOUT_MS} ms`
          : `the request to Telegram failed (${describeError(error).split(credentials.botToken).join('<token>')})`
      );
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new Error(`Telegram answered HTTP ${response.status}`);
  };
};

/** The sender of a bot with no Telegram chat: the message goes to the given writer. */
export const createPrintingSender =
  (write: (text: string) => void): Sender =>
  async ({ text }) => {
    write(`${text}\n`);
  };

/** In-memory unlock tokens for password-protected chats (per browser session). */
const tokens = new Map<string, string>();

export const unlockStore = {
  get: (chatId: string): string | null => tokens.get(chatId) || null,
  set: (chatId: string, token: string) => {
    tokens.set(chatId, token);
  },
  clear: (chatId: string) => {
    tokens.delete(chatId);
  },
};

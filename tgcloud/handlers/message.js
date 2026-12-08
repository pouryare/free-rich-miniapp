import { api, db } from "sdk";
import { eq } from "sdk/db";
import { drafts } from "../schema.js";
import { MINI_APP_URL, miniAppUrlReady } from "../lib/config.js";
import { addInbox } from "../lib/phase3.js";

export default async function (message) {
  if (!message.chat || message.chat.type !== "private") return;
  const chat_id = message.chat.id;
  const text = (message.text || "").trim();

  if (text === "/new") {
    await db.delete(drafts).where(eq(drafts.userId, message.from.id)).run();
    await api.sendMessage({ chat_id, text: "Draft cleared. Open the editor to start a new message." });
    return;
  }

  // Collect-to-editor inbox (Phase 3): file private text for later insertion.
  if (text && !text.startsWith("/")) {
    const urlMatch = text.match(/https?:\/\/\S+/);
    await addInbox(message.from.id, text.slice(0, 2000), urlMatch ? urlMatch[0] : null);
    return;
  }

  if (text.startsWith("/start") || text === "/editor") {
    if (!miniAppUrlReady()) {
      await api.sendMessage({ chat_id, text: "The editor is not configured yet: set MINI_APP_URL in tgcloud/lib/config.js and push again." });
      return;
    }
    await api.sendMessage({
      chat_id,
      text: "Rich Message Editor — compose formatted messages with a full GUI.",
      reply_markup: { inline_keyboard: [[{ text: "✍️ Open editor", web_app: { url: MINI_APP_URL } }]] },
    });
  }
}

/** Shared by the messages screens and their server actions. */

/**
 * The reactions anyone can give. The glyph is what people see on the message (the emoji is the
 * reaction itself, as in any chat app); the label names it for screen readers and the picker.
 * Keys match the check on public.chat_reactions.
 */
export const REACTIONS = [
  { key: "thumbs-up", glyph: "👍", label: "Agree" },
  { key: "thumbs-down", glyph: "👎", label: "Disagree" },
  { key: "done", glyph: "✅", label: "Done" },
  { key: "on-it", glyph: "⏳", label: "On it" },
  { key: "seen", glyph: "👀", label: "Seen" },
  { key: "thanks", glyph: "🙏", label: "Thank you" },
  { key: "heart", glyph: "❤️", label: "Appreciated" },
  { key: "question", glyph: "❓", label: "Question" },
  { key: "celebrate", glyph: "🎉", label: "Well done" },
  { key: "clap", glyph: "👏", label: "Applause" },
  { key: "spot-on", glyph: "💯", label: "Spot on" },
  { key: "fire", glyph: "🔥", label: "Brilliant" },
  { key: "laugh", glyph: "😂", label: "Funny" },
  { key: "thinking", glyph: "🤔", label: "Thinking" },
  { key: "surprised", glyph: "😮", label: "Surprised" },
  { key: "sad", glyph: "😢", label: "Sorry to hear" },
] as const;

export type ReactionKey = (typeof REACTIONS)[number]["key"];

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_FILES_PER_MESSAGE = 10;

/** A clinic reference such as SC-004821, which links to the patient for staff who can open them. */
export const CLINIC_REF_PATTERN = /\bSC-\d{6}\b/g;

/** Mentions everyone in the conversation. */
export const EVERYONE_MENTION = "@channel";

/** How often an open conversation checks for new messages while the tab is visible. */
export const POLL_MS = 4000;

/** How often the sidebar checks the Team messages unread count. */
export const UNREAD_POLL_MS = 30_000;

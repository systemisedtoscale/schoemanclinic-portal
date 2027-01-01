/** The channels a patient message can come on, shared by the screens and the server. */
export type Channel = "email" | "whatsapp" | "facebook" | "instagram" | "google" | "live_chat" | "call";

export const CHANNEL_LABELS: Record<Channel, string> = {
  email: "Email",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  instagram: "Instagram",
  google: "Google",
  live_chat: "Website chat",
  call: "Phone call",
};

/** Facebook and Instagram: read only by someone who is both a doctor and an admin. The database applies the rule. */
export function isSocial(channel: string): boolean {
  return channel === "facebook" || channel === "instagram";
}

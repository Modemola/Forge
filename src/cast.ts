export const ROLES = ["JUDGE", "DEFENDANT", "WITNESS", "CLERK"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/**
 * Starting voices. These ids are listed in Twilio's own Conversation Relay
 * docs, so they are valid, but they were not chosen by ear. Audition and
 * override them with VOICE_* before recording the demo.
 * Lower stability gives v4 more freedom to act on tags such as [sighs].
 */
export const VOICES: Record<Role, string> = {
  JUDGE: process.env.VOICE_JUDGE || "Fahco4VZzobUeiPqni1S-v4-0.4_0.8",
  DEFENDANT: process.env.VOICE_DEFENDANT || "9Ft9sm9dzvprPILZmLJl-v4-0.3_0.8",
  WITNESS: process.env.VOICE_WITNESS || "mCQMfsqGDT6IDkEKR20a-v4-0.3_0.8",
  CLERK: process.env.VOICE_CLERK || "UgBBYS2sOqTuMpoF3BR0-v4-0.5_0.8",
};

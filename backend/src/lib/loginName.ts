import { z } from "zod";

/** What a user signs in with, stored in User.email: an email address or a simple username. */
export const loginName = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => z.email().safeParse(v).success || /^[a-z0-9][a-z0-9._-]{2,49}$/.test(v), {
    message: "Use an email address, or a username of at least 3 letters or numbers (no spaces)",
  });

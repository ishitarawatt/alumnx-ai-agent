import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { config } from "./config";
import { query } from "./db";

/**
 * No sign-up wall: each browser gets a random id in a signed, http-only cookie. That is enough
 * to bring people back to their chats, and there is no email or password to leak.
 */
const USER_COOKIE = "uid";
const ADMIN_COOKIE = "dash";
const YEAR = 60 * 60 * 24 * 365;

let secret: Promise<string> | undefined;

/** Uses SESSION_SECRET if set. Otherwise the first request creates one that every instance then shares. */
function sessionSecret(): Promise<string> {
  secret ??= loadSecret().catch((error) => {
    secret = undefined;
    throw error;
  });
  return secret;
}

async function loadSecret(): Promise<string> {
  if (config.sessionSecret) return config.sessionSecret;
  await query("INSERT INTO settings (key, value) VALUES ('session_secret', $1) ON CONFLICT (key) DO NOTHING", [
    randomBytes(32).toString("base64url"),
  ]);
  const [row] = await query<{ value: string }>("SELECT value FROM settings WHERE key = 'session_secret'");
  return row.value;
}

const sign = async (value: string) => createHmac("sha256", await sessionSecret()).update(value).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = createHmac("sha256", "compare").update(a).digest();
  const y = createHmac("sha256", "compare").update(b).digest();
  return timingSafeEqual(x, y);
}

const seal = async (value: string) => `${value}.${await sign(value)}`;

async function unseal(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const value = token.slice(0, dot);
  return safeEqual(token.slice(dot + 1), await sign(value)) ? value : null;
}

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP_COOKIES,
  path: "/",
  maxAge,
});

export async function currentUser(): Promise<string | null> {
  return unseal((await cookies()).get(USER_COOKIE)?.value);
}

export async function requireUser(): Promise<string> {
  const jar = await cookies();
  const id = (await unseal(jar.get(USER_COOKIE)?.value)) ?? randomUUID();
  jar.set(USER_COOKIE, await seal(id), cookieOptions(YEAR));
  await query("INSERT INTO users (id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  return id;
}

export async function forgetUserCookie() {
  (await cookies()).delete(USER_COOKIE);
}

export async function isAdmin(): Promise<boolean> {
  const value = await unseal((await cookies()).get(ADMIN_COOKIE)?.value);
  if (!value?.startsWith("admin:")) return false;
  return Number(value.slice(6)) > Date.now();
}

export async function startAdminSession() {
  const hours = 12;
  const expires = Date.now() + hours * 3_600_000;
  (await cookies()).set(ADMIN_COOKIE, await seal(`admin:${expires}`), cookieOptions(hours * 3600));
}

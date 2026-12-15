// Cookie sessions: a signed JWT (HS256) in an httpOnly cookie.
// The user's identity for every tool/route comes from HERE, never from the AI.
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";

export type Role = "PATIENT" | "RECEPTION" | "DOCTOR";
export type Session = { uid: number; role: Role; name: string; doctorId: number | null };

const COOKIE = "shifacare_session";
const secret = () => new TextEncoder().encode(process.env.SESSION_SECRET);

export async function createSession(s: Session) {
  const token = await new SignJWT(s)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload as unknown as Session;
  } catch {
    return null;
  }
}

export class AuthError extends Error {
  constructor(public status: 401 | 403) {
    super(status === 401 ? "Please log in." : "You don't have access to this.");
  }
}

/** For route handlers: throws AuthError unless the session has one of the roles. */
export async function requireRole(...roles: Role[]): Promise<Session> {
  const s = await getSession();
  if (!s) throw new AuthError(401);
  if (!roles.includes(s.role)) throw new AuthError(403);
  return s;
}

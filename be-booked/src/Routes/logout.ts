import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import { audit } from "../lib/audit";
import { AUTH_COOKIE } from "../lib/config";
import { verifyRequestToken } from "../Middleware/md";

const logout = new Hono();

logout.post("/", async (c) => {
  const user = verifyRequestToken(c);
  deleteCookie(c, AUTH_COOKIE, {
    path: "/",
    secure: true,
    sameSite: "None",
    httpOnly: true
  });
  if (user) {
    await audit(c, { action: "AUTH_LOGOUT", status: "SUCCESS", userId: user.id });
  }
  return c.json({ message: "Berhasil logout" });
});

export default logout;

import { Hono } from "hono";
import prisma from "../db";
import { cleanString, parseId } from "../lib/validate";
import adminOnly from "../Middleware/adminOnly";

// ACCOUNTING / AUDITING: ADMIN dapat menelusuri jejak aktivitas.
// GET /audit?page=1&limit=50&action=AUTH_LOGIN&userId=3&status=FAILURE
const auditRoute = new Hono();

auditRoute.get("/", adminOnly, async (c) => {
  const page = parseId(c.req.query("page")) ?? 1;
  const limit = Math.min(parseId(c.req.query("limit")) ?? 50, 200);
  const action = cleanString(c.req.query("action"), 64);
  const status = cleanString(c.req.query("status"), 16);
  const userId = parseId(c.req.query("userId"));

  const where = {
    ...(action ? { action } : {}),
    ...(status ? { status } : {}),
    ...(userId ? { userId } : {})
  };

  const [total, data] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit
    })
  ]);

  return c.json({ data, meta: { page, limit, total } });
});

export default auditRoute;

import { requireRole } from "./requireRole";

const adminOnly = requireRole("ADMIN");
export default adminOnly;

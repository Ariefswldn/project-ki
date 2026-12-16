import { requireRole } from "./requireRole";

const userOnly = requireRole("USER");
export default userOnly;

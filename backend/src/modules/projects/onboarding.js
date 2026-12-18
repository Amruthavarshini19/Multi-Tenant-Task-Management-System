import { createDefaultProject } from "./project.service.js";

/** Everything a brand-new workspace starts with. Runs inside the caller's transaction. */
export async function setUpNewWorkspace(client, { orgId, userId }) {
    await createDefaultProject(client, { orgId, userId, name: "General" });
}

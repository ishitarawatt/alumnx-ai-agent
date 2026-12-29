import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "../config";
import type { Job, ResumeProfile } from "../types";
import { extractJobs } from "./normalise";

/**
 * The only two portal tools this app can call. The server also offers post_job, which creates a
 * real listing, so the limit sits in code where a clever prompt cannot reach it.
 */
const ALLOWED = ["search_jobs_by_keyword", "search_jobs_by_resume"] as const;
type AllowedTool = (typeof ALLOWED)[number];

type InputSchema = { properties?: Record<string, { type?: string | string[] }>; required?: string[] };

export class JobPortal {
  private schemas = new Map<string, InputSchema>();
  private constructor(private client: Client) {}

  static async open(): Promise<JobPortal> {
    if (!config.mcpUrl) throw new Error("ALUMNX_MCP_URL is not set");
    const client = new Client({ name: "alumnx-ai-agent", version: "1.0.0" });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(config.mcpUrl)), { timeout: 15_000 });
      const portal = new JobPortal(client);
      const { tools } = await client.listTools(undefined, { timeout: 15_000 });
      for (const tool of tools) portal.schemas.set(tool.name, tool.inputSchema as InputSchema);
      return portal;
    } catch (error) {
      await client.close().catch(() => {});
      throw new Error(withoutSecret(error));
    }
  }

  async searchByKeyword(keyword: string): Promise<Job[]> {
    return this.call("search_jobs_by_keyword", (name, isList) => {
      if (/keyword|query|search|^q$|term|title|role/.test(name)) return isList ? [keyword] : keyword;
      if (/limit|count|top|size|max/.test(name)) return 25;
    });
  }

  /** Sends skills and roles, never contact details or the original file. */
  async searchByResume(profile: ResumeProfile): Promise<Job[]> {
    const text = [
      profile.headline,
      `Experience: ${profile.yearsExperience} years`,
      `Target roles: ${profile.targetRoles.join(", ")}`,
      `Skills: ${profile.skills.join(", ")}`,
      ...profile.highlights,
    ].join("\n");
    return this.call("search_jobs_by_resume", (name, isList) => {
      if (/skill/.test(name)) return isList ? profile.skills : profile.skills.join(", ");
      if (/resume|cv|text|content|query|profile/.test(name)) return text;
      if (/experience|years/.test(name)) return profile.yearsExperience;
      if (/role|title/.test(name)) return isList ? profile.targetRoles : (profile.targetRoles[0] ?? "");
      if (/limit|count|top|size|max/.test(name)) return 25;
    });
  }

  /** Fills arguments from the schema the server publishes, so a renamed field does not break the search. */
  private async call(tool: AllowedTool, valueFor: (name: string, isList: boolean) => unknown): Promise<Job[]> {
    if (!ALLOWED.includes(tool)) throw new Error("Tool not allowed");
    const schema = this.schemas.get(tool);
    if (!schema) throw new Error(`The jobs portal does not offer ${tool}`);
    const args: Record<string, unknown> = {};
    for (const [name, spec] of Object.entries(schema.properties ?? {})) {
      const value = valueFor(name.toLowerCase(), [spec.type].flat().includes("array"));
      if (value !== undefined) args[name] = value;
    }
    const missing = (schema.required ?? []).filter((name) => !(name in args));
    if (missing.length) throw new Error(`${tool} needs ${missing.join(", ")}`);
    try {
      const result = await this.client.callTool({ name: tool, arguments: args }, undefined, { timeout: 20_000 });
      if (result.isError) throw new Error(`${tool} returned an error`);
      return extractJobs(result);
    } catch (error) {
      throw new Error(withoutSecret(error));
    }
  }

  close() {
    return this.client.close().catch(() => {});
  }
}

/** The portal link is a credential, and network errors like to quote the URL. */
export function withoutSecret(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!config.mcpUrl) return message;
  const token = new URL(config.mcpUrl).pathname.split("/").at(-1) || config.mcpUrl;
  return message.replaceAll(config.mcpUrl, "[jobs portal]").replaceAll(token, "[hidden]");
}

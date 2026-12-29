import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

/** A local MCP server with the same tool names as Alumnx Jobs. Every company here is made up. */
export const TEST_JOBS = [
  { id: 1, title: "AI Engineer", company: "Testco Agents", location: "Remote, India", skills: ["TypeScript", "Node.js", "LLM APIs"], description: "Build AI agents that read invoices. TypeScript, Node.js and LLM APIs. Experience: 0 to 2 years.", link: "https://alumnx.com/jobs/test-1" },
  { id: 2, title: "Full Stack Developer", company: "Sample Labs", location: "Gurugram, India", skills: ["React", "PostgreSQL"], description: "React and PostgreSQL product team. Experience: 1 to 3 years.", link: "https://alumnx.com/jobs/test-2" },
  { id: 3, title: "Principal AI Engineer", company: "Placeholder Systems", location: "Bengaluru, India", skills: ["Python"], description: "Lead the AI platform. Experience: 8 to 12 years.", link: "https://alumnx.com/jobs/test-3" },
  { id: 4, title: "Growth Lead", company: "Demo Media", location: "Delhi, India", skills: ["Paid Marketing"], description: "Own creator partnerships and paid marketing.", link: "https://alumnx.com/jobs/test-4" },
  { id: 5, title: "Software Engineer, AI", company: "Example Foods", location: "Hyderabad, India", skills: ["Python", "React"], description: "Python and React. On-site. Experience is no bar, freshers can apply.", link: "https://alumnx.com/jobs/test-5" },
];

export async function startFakePortal() {
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  let down = false;
  const reply = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });

  const server = createServer(async (req, res) => {
    if (down) {
      res.statusCode = 500;
      res.end("down");
      return;
    }
    const mcp = new McpServer({ name: "fake-jobs", version: "1.0.0" });
    mcp.registerTool("search_jobs_by_keyword", { inputSchema: { keyword: z.string() } }, async (args) => {
      calls.push({ tool: "search_jobs_by_keyword", args });
      const first = args.keyword.toLowerCase().split(" ")[0];
      return reply({ jobs: TEST_JOBS.filter((j) => j.title.toLowerCase().includes(first)) });
    });
    mcp.registerTool("search_jobs_by_resume", { inputSchema: { resume_text: z.string(), limit: z.number().optional() } }, async (args) => {
      calls.push({ tool: "search_jobs_by_resume", args });
      return reply({ jobs: [TEST_JOBS[3], TEST_JOBS[2], TEST_JOBS[4], TEST_JOBS[1]] });
    });
    mcp.registerTool("post_job", { inputSchema: { title: z.string() } }, async (args) => {
      calls.push({ tool: "post_job", args });
      return reply({ ok: true });
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp/secret-token-123`,
    calls,
    setDown: (value: boolean) => (down = value),
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }),
  };
}

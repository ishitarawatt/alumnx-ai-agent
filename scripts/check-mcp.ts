/**
 * npm run check:mcp
 * Connects to the jobs portal with ALUMNX_MCP_URL and runs both searches, so you can see real
 * listings arrive before using the chat. It never calls post_job.
 */
import { JobPortal } from "../lib/jobs/portal";
import type { Job } from "../lib/types";

const show = (label: string, jobs: Job[]) => {
  console.log(`\n${label}: ${jobs.length} jobs`);
  for (const j of jobs.slice(0, 3)) console.log(`  ${j.title} | ${j.company} | ${j.location || "no location"} | years: ${j.minYears ?? "?"} | ${j.url}`);
};

const portal = await JobPortal.open();
show("Keyword search, AI Engineer", await portal.searchByKeyword("AI Engineer"));
show(
  "Resume search",
  await portal.searchByResume({
    headline: "Full-stack developer",
    yearsExperience: 1,
    skills: ["TypeScript", "React", "Node.js", "Python", "PostgreSQL"],
    targetRoles: ["Full Stack Developer", "AI Engineer"],
    education: [],
    locations: [],
    highlights: ["Built and deployed a RAG chatbot"],
  }),
);
await portal.close();

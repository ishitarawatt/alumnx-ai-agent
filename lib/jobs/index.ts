import type { UsageMeter } from "../llm";
import type { Job, JobResults, ResumeProfile } from "../types";
import { dedupe } from "./normalise";
import { JobPortal } from "./portal";
import { rankJobs } from "./rank";

/**
 * The portal's own resume search is one of several searches, not the answer. Adding a keyword
 * search per target role finds listings it misses, and the merged list is then re-ranked.
 */
export async function recommendJobs(
  profile: ResumeProfile,
  usage: UsageMeter,
  options: { location?: string; role?: string } = {},
): Promise<JobResults> {
  const portal = await JobPortal.open();
  try {
    const roles = options.role ? [options.role] : profile.targetRoles;
    const searches = await Promise.allSettled([
      portal.searchByResume(profile),
      ...roles.slice(0, 3).map((role) => portal.searchByKeyword(role)),
    ]);
    const found = searches.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
    const failed = searches.find((s) => s.status === "rejected");
    if (!found.length && failed) throw failed.reason;
    return await rankJobs(dedupe(found), profile, usage, { location: options.location, preference: options.role });
  } finally {
    await portal.close();
  }
}

export async function searchJobs(keyword: string): Promise<Job[]> {
  const portal = await JobPortal.open();
  try {
    return await portal.searchByKeyword(keyword);
  } finally {
    await portal.close();
  }
}

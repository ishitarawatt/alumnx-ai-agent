import { experience } from "@/lib/format";
import type { JobResults } from "@/lib/types";
import { ArrowIcon, PinIcon } from "./icons";

const strength = (score: number) => (score >= 75 ? "Strong match" : score >= 55 ? "Good match" : "Worth a look");

export function JobCards({ results }: { results: JobResults }) {
  return (
    <ul className="jobs">
      {results.jobs.map((job) => {
        const years = experience(job.minYears, job.maxYears);
        return (
          <li key={job.url} className="job">
            <h3>{job.title}</h3>
            <p className="job-company">{job.company}</p>
            <p className="job-meta">
              {job.location && <span><PinIcon />{job.location}</span>}
              {years && <span>{years}</span>}
            </p>
            {job.score > 0 && (
              <p className="job-score">
                <span className="meter" aria-hidden="true"><i style={{ width: `${job.score}%` }} /></span>
                {strength(job.score)} · {job.score}%
              </p>
            )}
            {job.why && <p className="job-why">{job.why}</p>}
            {job.gap && <p className="job-gap"><b>Prepare:</b> {job.gap}</p>}
            <a className="job-link" href={job.url} target="_blank" rel="noopener noreferrer">View job<ArrowIcon /></a>
          </li>
        );
      })}
    </ul>
  );
}

export type Stage =
  | "plan"
  | "answer"
  | "retrieve"
  | "resume_parse"
  | "job_rank"
  | "label"
  | "summary";

export const STAGE_LABELS: Record<Stage, string> = {
  plan: "Planning and tool calls",
  answer: "Writing the answer",
  retrieve: "Knowledge base search",
  resume_parse: "Reading the resume",
  job_rank: "Ranking jobs",
  label: "Topic and sentiment",
  summary: "Conversation memory",
};

export type UsageEvent = {
  stage: Stage;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costUsd: number | null;
  latencyMs: number;
};

export type Source = { id: string; title: string };

export type ResumeProfile = {
  headline: string;
  yearsExperience: number;
  skills: string[];
  targetRoles: string[];
  education: string[];
  locations: string[];
  highlights: string[];
};

export type Job = {
  title: string;
  company: string;
  location: string;
  description: string;
  skills: string[];
  /** Always the link the portal returned. The model never writes links. */
  url: string;
  minYears: number | null;
  maxYears: number | null;
};

export type RankedJob = Omit<Job, "description"> & {
  score: number;
  why: string;
  gap: string;
};

export type JobResults = {
  jobs: RankedJob[];
  found: number;
  tooSenior: number;
};

export type Rating = "happy" | "neutral" | "not_happy";

export const RATINGS: Rating[] = ["happy", "neutral", "not_happy"];
export const RATING_LABELS: Record<Rating, string> = {
  happy: "Happy",
  neutral: "Neutral",
  not_happy: "Not happy",
};

export const TOPICS = [
  "programs_and_fees",
  "schedule_and_curriculum",
  "talent_hunt",
  "about_alumnx",
  "success_stories",
  "career_advice",
  "jobs_and_resume",
  "small_talk",
  "off_topic",
] as const;
export type Topic = (typeof TOPICS)[number];

export const TOPIC_LABELS: Record<Topic, string> = {
  programs_and_fees: "Programs and fees",
  schedule_and_curriculum: "Schedule and curriculum",
  talent_hunt: "FDE Talent Hunt",
  about_alumnx: "About Alumnx",
  success_stories: "Success stories",
  career_advice: "Career advice",
  jobs_and_resume: "Jobs and resume",
  small_talk: "Small talk",
  off_topic: "Off topic",
};

export type Attachment = { name: string; kind: "pdf" | "docx" };

export type MessageUsage = {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  stages: UsageEvent[];
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  attachment?: Attachment;
  sources?: Source[];
  jobResults?: JobResults;
  rating?: Rating | null;
  usage?: MessageUsage;
};

export type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: string;
  preview: string;
};

export type ChatEvent =
  | { type: "start"; conversationId: string; title: string }
  | { type: "status"; text: string }
  | { type: "done"; message: ChatMessage }
  | { type: "error"; text: string };

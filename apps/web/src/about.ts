import type { InjectionKey } from "vue";

export const ABOUT = ["method", "privacy", "licenses"] as const;
export type AboutPanel = (typeof ABOUT)[number];
export type AboutTopic = AboutPanel | "support" | "sources";

export const aboutOf = (hash: string): AboutTopic | undefined =>
  [...ABOUT, "support", "sources"].find((topic) => `#${topic}` === hash) as
    | AboutTopic
    | undefined;

export const aboutPanel = (topic: AboutTopic): AboutPanel =>
  topic === "support" ? "method" : topic === "sources" ? "licenses" : topic;

export const OPEN_ABOUT: InjectionKey<(topic: AboutTopic) => void> =
  Symbol("open-about");

import { expect, test } from "vitest";
import { actionIcon, jobIcon } from "./icons";

const asset = (path: string) =>
  `https://v2.xivapi.com/api/asset?path=${path}&format=webp&version=a6763f1ad063eb10`;

test("actions and jobs link to their game icons on XIVAPI at the pinned game version", () => {
  expect(actionIcon(25859)).toBe(asset("ui/icon/002000/002646.tex")); // Glare III
  expect(jobIcon("WHM")).toBe(asset("ui/icon/062000/062124.tex"));
  expect(jobIcon("PCT")).toBe(asset("ui/icon/062000/062142.tex"));
  expect(actionIcon(7)).toBeUndefined(); // auto attack is not a player action in the table
  expect(jobIcon("unknown")).toBeUndefined();
});

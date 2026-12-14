import { expect, test } from "vitest";
import { actionIcon, jobIcon } from "./icons";

test("actions and jobs map to their game icon files", () => {
  expect(actionIcon(25859)).toBe("/icons/2646.webp"); // Glare III
  expect(jobIcon("WHM")).toBe("/icons/62124.webp");
  expect(jobIcon("PCT")).toBe("/icons/62142.webp");
  expect(actionIcon(7)).toBeUndefined(); // auto attack is not a player action in the table
  expect(jobIcon("unknown")).toBeUndefined();
});

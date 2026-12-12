import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { historyGroups } from "../src/ui/HistoryPanel";
import { QuickSwitch } from "../src/ui/QuickSwitch";
import type { ModelProfile } from "../src/core/types";

it("groups local calendar dates, preserves chronological order and never duplicates pins", () => {
  const now = new Date(2026, 2, 9, 0, 15);
  const entries = [0, 1, 6, 7, 29, 30, 70].map((age, index) => {
    const date = new Date(2026, 2, 9 - age, 0, 1).toISOString();
    return {
      id: String(index),
      createdAt: date,
      updatedAt: date,
      title: "Topic",
      pinned: index === 6,
    };
  });
  expect(
    historyGroups(entries, now).map((g) => [g.label, g.rows.map((r) => r.id)]),
  ).toEqual([
    ["Pinned", ["6"]],
    ["Today", ["0"]],
    ["Yesterday", ["1"]],
    ["Previous 7 days", ["2"]],
    ["Previous 30 days", ["3", "4"]],
    ["Older", ["5"]],
  ]);
  expect(historyGroups([], now)).toEqual([]);
});

it("shows only supported effort choices and distinguishes current and default without displaying connection details", () => {
  const first = {
    id: "first",
    displayName: "Work",
    model: "deepseek-flash",
    provider: "deepseek",
    baseURL: "https://example.invalid/v1",
    reasoningEnabled: true,
    reasoningEffort: "high",
  } as ModelProfile;
  const second = {
    ...first,
    id: "second",
    displayName: "Travel",
    model: "deepseek-flash",
    provider: "custom" as const,
  };
  const render = (profile: ModelProfile) =>
    renderToStaticMarkup(
      <QuickSwitch
        profile={profile}
        profiles={[first, second]}
        defaultProfileID="second"
        save={() => {}}
        close={() => {}}
        advanced={() => {}}
        manage={() => {}}
      />,
    );
  const html = render(first);
  expect(html.match(/class="zaichat-quick-profile"/g)).toHaveLength(2);
  expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  expect(html.match(/class="zaichat-default-tag"/g)).toHaveLength(1);
  expect(html).not.toContain("example.invalid");
  expect(html.match(/aria-pressed=/g)).toHaveLength(4);
  expect(render(second)).not.toContain("zaichat-quick-effort");
});

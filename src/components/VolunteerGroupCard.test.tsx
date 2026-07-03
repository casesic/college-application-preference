import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VolunteerGroupCard } from "../App";
import { VolunteerGroup } from "../domain/types";

describe("VolunteerGroupCard render isolation", () => {
  it("does not re-render an unaffected card when another group changes", () => {
    const onRender = vi.fn();
    const callbacks = {
      onArchive: vi.fn(),
      onRestore: vi.fn(),
      onPermanentDelete: vi.fn(),
      onMoveToTier: vi.fn(),
      onEdit: vi.fn(),
      onToggleLock: vi.fn(),
      onToggleMajorSelected: vi.fn(),
      onMoveMajorRank: vi.fn(),
      onClearMajorSelection: vi.fn(),
    };
    const groupA = makeGroup("a");
    const groupB = makeGroup("b");
    const view = render(
      <>
        <VolunteerGroupCard group={groupA} tier="rush" displayNumber={1} isHighlighted={false} onRender={onRender} {...callbacks} />
        <VolunteerGroupCard group={groupB} tier="rush" displayNumber={2} isHighlighted={false} onRender={onRender} {...callbacks} />
      </>,
    );

    expect(onRender.mock.calls.map(([id]) => id)).toEqual(["a", "b"]);
    onRender.mockClear();

    view.rerender(
      <>
        <VolunteerGroupCard
          group={{ ...groupA, majors: [{ ...groupA.majors[0], selected: true, rank: 1 }] }}
          tier="rush"
          displayNumber={1}
          isHighlighted={false}
          onRender={onRender}
          {...callbacks}
        />
        <VolunteerGroupCard group={groupB} tier="rush" displayNumber={2} isHighlighted={false} onRender={onRender} {...callbacks} />
      </>,
    );

    expect(onRender.mock.calls.map(([id]) => id)).toEqual(["a"]);
  });
});

function makeGroup(id: string): VolunteerGroup {
  return {
    id,
    source: "manual",
    canonicalKey: `${id}|501`,
    title: `${id}大学｜专业组 501`,
    schoolName: `${id}大学`,
    groupCode: "501",
    majors: [{ id: `${id}-m1`, name: "专业1", selected: false, rank: null }],
    warnings: [],
  };
}

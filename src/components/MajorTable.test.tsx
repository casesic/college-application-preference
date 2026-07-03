import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MajorTable } from "./MajorTable";

const row = {
  id: "m1",
  selected: false,
  rank: null,
  canSelect: true,
  code: "A1",
  nameAndNote: "很长的专业名称 / 备注",
  durationAndTuition: "4年 / 5000元",
  plan2026: "6人",
  lowestScore2025: "600",
  lowestRank2025: "10000",
};

describe("MajorTable", () => {
  it("renders selection controls plus the same six source headers", () => {
    render(<MajorTable rows={[row]} />);

    const headers = screen.getAllByRole("columnheader").map((header) => header.textContent);
    expect(headers).toEqual([
      "填报",
      "组内志愿",
      "专业代号",
      "专业名称 / 备注",
      "学制 / 学费",
      "2026 计划",
      "2025 最低分",
      "2025 最低位次",
    ]);
  });

  it("does not collapse to fewer columns when values are missing", () => {
    render(
      <MajorTable
        rows={[
          {
            id: "m-empty",
            selected: false,
            rank: null,
            canSelect: true,
            code: "无",
            nameAndNote: "未知专业",
            durationAndTuition: "无",
            plan2026: "无",
            lowestScore2025: "无",
            lowestRank2025: "无",
          },
        ]}
      />,
    );

    const rowGroups = screen.getAllByRole("row");
    expect(within(rowGroups[1]).getAllByRole("cell")).toHaveLength(8);
  });

  it("keeps selected state visible and disables unselected rows when the group is full", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const selectedRow = { ...row, id: "m1", selected: true, rank: 1 };
    const fullBlockedRow = { ...row, id: "m7", nameAndNote: "第七个专业", canSelect: false };

    render(<MajorTable rows={[selectedRow, fullBlockedRow]} onToggleSelected={onToggle} />);

    expect(screen.getByText("志愿1")).toBeInTheDocument();
    expect(screen.getByLabelText("选择很长的专业名称 / 备注")).toBeChecked();
    expect(screen.getByLabelText("选择第七个专业")).toBeDisabled();

    await user.click(screen.getByLabelText("选择很长的专业名称 / 备注"));
    expect(onToggle).toHaveBeenCalledWith("m1");
  });
});

import * as XLSX from "xlsx";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { savePersistedState } from "./domain/storage";
import { LayoutState, VolunteerPlan } from "./domain/types";

function makeExcelFile(rows: unknown[][] = [
  ["专业组1", "1042(501)", "天津大学", "A1", "工科试验班", "620/3000", 4, 5800, 2],
  ["专业组1", "1042(501)", "天津大学", "A2", "建筑类", "618/3200", 5, 5800, 1],
]): File {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["夸克志愿表 测试", "", "", "", "", "", "", "", "", ""],
    ["志愿序号", "专业组代码", "院校名称", "专业\n代码", "专业名称", "最低分/排名\n2025首选物理", "学制", "学费", "招生\n人数"],
    ...rows,
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet0");
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return new File([bytes], "夸克志愿表.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

function makeMarkdownFile(): File {
  return new File(
    [
      `# 高考志愿表

## 一、冲（冲刺志愿）

### 测试大学｜专业组 501
- 院校代码：1001
- 选科要求：物理

| 专业代号 | 专业名称 / 备注 | 学制 / 学费 | 2026 计划 | 2025 最低分 | 2025 最低位次 |
|---|---|---:|---:|---:|---:|
| A1 | 计算机科学 | 4年 / 5000元 | 2 | 600 | 10000 |
| A2 | 软件工程 | 4年 / 5000元 | 2 | 598 | 11000 |

## 二、稳（稳妥志愿）

## 三、保底（保底志愿）
`,
    ],
    "志愿表.md",
    { type: "text/markdown" },
  );
}

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: URL.createObjectURL ?? (() => "blob:test"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: URL.revokeObjectURL ?? (() => undefined),
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  });

  it("starts blank without rendering any default volunteer plan", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: "高考志愿排序器" })).toBeInTheDocument();
    expect(screen.getByText("一个院校专业组是一条志愿。请从本地导入 Markdown 或夸克 Excel 开始整理。")).toBeInTheDocument();
    expect(screen.getByText("导入 Markdown")).toBeInTheDocument();
    expect(screen.getByText("导入夸克 Excel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建空白志愿表" })).toBeInTheDocument();
    expect(screen.getByText("等待导入志愿表")).toBeInTheDocument();
    expect(screen.queryByText("已载入默认志愿表")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("志愿目录")).not.toBeInTheDocument();
    expect(screen.queryByText("示例大学 A")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("detects a draft but only restores it after explicit confirmation", async () => {
    const draft = makeDraftPlan();
    savePersistedState("volunteer-sorter:draft", draft.plan, draft.layout, "草稿.md");

    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "高考志愿排序器" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "检测到本地草稿" })).toBeInTheDocument();
    expect(screen.queryByText("草稿大学")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "继续本地草稿" }));

    const directory = await screen.findByLabelText("志愿目录");
    expect(within(directory).getByText("草稿大学")).toBeInTheDocument();
    expect(screen.getByText("已选 1/6")).toBeInTheDocument();
  });

  it("imports Markdown from the welcome page and keeps draft restoration explicit after reload", async () => {
    const user = userEvent.setup();
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const { unmount } = render(<App />);

    await user.upload(screen.getByLabelText("导入 Markdown") as HTMLInputElement, makeMarkdownFile());

    const directory = await screen.findByLabelText("志愿目录");
    expect(within(directory).getByText("测试大学")).toBeInTheDocument();
    await user.click(screen.getByLabelText("选择计算机科学"));
    expect(screen.getByText("已选 1/6")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "导出当前 Markdown" }));
    expect(anchorClick).toHaveBeenCalled();

    await waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
    unmount();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "高考志愿排序器" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "检测到本地草稿" })).toBeInTheDocument();
    expect(screen.queryByLabelText("志愿目录")).not.toBeInTheDocument();
  });

  it("creates a blank plan, imports Excel through replacement, and clears the local draft back to welcome", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "新建空白志愿表" }));
    expect(await screen.findByLabelText("志愿目录")).toBeInTheDocument();

    await user.upload(screen.getByLabelText("导入夸克 Excel") as HTMLInputElement, makeExcelFile());
    const directory = await screen.findByLabelText("志愿目录");
    expect(within(directory).getByText("天津大学")).toBeInTheDocument();
    expect(within(directory).getByText("待整理").nextSibling?.textContent).toBe("1");

    await user.click(screen.getByRole("button", { name: "清除本地记录" }));
    expect(await screen.findByRole("heading", { name: "高考志愿排序器" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "检测到本地草稿" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("志愿目录")).not.toBeInTheDocument();
  });
});

function makeDraftPlan(): { plan: VolunteerPlan; layout: LayoutState } {
  const plan: VolunteerPlan = {
    preambleMarkdown: "# 草稿",
    groupsById: {
      g1: {
        id: "g1",
        source: "manual",
        canonicalKey: "draft|501",
        title: "草稿大学｜专业组 501",
        schoolName: "草稿大学",
        groupCode: "501",
        majors: [
          { id: "m1", code: "A1", name: "草稿专业", selected: true, rank: 1 },
          { id: "m2", code: "A2", name: "未选专业", selected: false, rank: null },
        ],
        warnings: [],
      },
    },
  };
  return { plan, layout: { pending: [], rush: ["g1"], steady: [], safe: [], removed: [] } };
}

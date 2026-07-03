import { memo } from "react";
import { MajorDisplayRow } from "../domain/display";

type MajorTableProps = {
  rows: MajorDisplayRow[];
  disabled?: boolean;
  onToggleSelected?: (majorId: string) => void;
  onMoveRank?: (majorId: string, direction: -1 | 1) => void;
  onClearSelection?: () => void;
};

export const MajorTable = memo(function MajorTable({
  rows,
  disabled,
  onToggleSelected,
  onMoveRank,
  onClearSelection,
}: MajorTableProps) {
  const selectedCount = rows.filter((row) => row.selected).length;
  return (
    <div className="major-table-scroll">
      <div className="major-selection-toolbar">
        <span>已选 {selectedCount}/6</span>
        <button type="button" onClick={onClearSelection} disabled={disabled || !onClearSelection || selectedCount === 0}>
          清空选择
        </button>
      </div>
      <table className="major-table">
        <colgroup>
          <col className="major-col-select" />
          <col className="major-col-choice" />
          <col className="major-col-code" />
          <col className="major-col-name" />
          <col className="major-col-duration" />
          <col className="major-col-plan" />
          <col className="major-col-score" />
          <col className="major-col-rank" />
        </colgroup>
        <thead>
          <tr>
            <th>填报</th>
            <th>组内志愿</th>
            <th>专业代号</th>
            <th>专业名称 / 备注</th>
            <th>学制 / 学费</th>
            <th>2026 计划</th>
            <th>2025 最低分</th>
            <th>2025 最低位次</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={row.selected ? "major-row selected" : "major-row unselected"}>
              <td>
                <input
                  type="checkbox"
                  checked={row.selected}
                  disabled={disabled || !onToggleSelected || !row.canSelect}
                  aria-label={`选择${row.nameAndNote}`}
                  onChange={() => onToggleSelected?.(row.id)}
                />
              </td>
              <td>
                {row.selected ? (
                  <div className="major-rank-controls">
                    <span className="major-rank-badge">志愿{row.rank}</span>
                    <button
                      type="button"
                      onClick={() => onMoveRank?.(row.id, -1)}
                      disabled={disabled || !onMoveRank || row.rank === 1}
                      title="上移专业志愿"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveRank?.(row.id, 1)}
                      disabled={disabled || !onMoveRank || row.rank === selectedCount}
                      title="下移专业志愿"
                    >
                      ↓
                    </button>
                  </div>
                ) : (
                  <span className="major-rank-empty">{selectedCount >= 6 ? "已满" : "未选"}</span>
                )}
              </td>
              <td>{row.code}</td>
              <td className="major-name-cell">{row.nameAndNote}</td>
              <td>{row.durationAndTuition}</td>
              <td>{row.plan2026}</td>
              <td>{row.lowestScore2025}</td>
              <td>{row.lowestRank2025}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

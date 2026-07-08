"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Trash2, UnfoldVertical } from "lucide-react";
import toast from "react-hot-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SerializedProspect } from "@/lib/prospects";
import {
  PROSPECT_STATUS_OPTIONS,
  PROSPECT_PRIORITY_OPTIONS,
  PROSPECT_CHANNEL_OPTIONS,
  PROSPECT_OUTCOME_OPTIONS,
  PROSPECT_STATUS_BADGE,
  PROSPECT_PRIORITY_BADGE,
} from "@/lib/constants";

type ProspectRow = SerializedProspect;

type EditableKey = Exclude<keyof ProspectRow, "id" | "sortOrder" | "rowHeight">;

const DEFAULT_ROW_HEIGHT = 29;
const MIN_ROW_HEIGHT = 24;
const MAX_ROW_HEIGHT = 600;

type ColumnType = "text" | "select" | "date" | "number" | "longtext";

interface ColumnDef {
  key: EditableKey;
  label: string;
  type: ColumnType;
  width: string;
  options?: readonly string[];
}

const COLUMNS: ColumnDef[] = [
  { key: "status", label: "Status", type: "select", width: "w-28", options: PROSPECT_STATUS_OPTIONS },
  { key: "repId", label: "Rep", type: "select", width: "w-32" },
  { key: "businessName", label: "Business Name", type: "text", width: "min-w-[200px]" },
  { key: "ownerContact", label: "Owner/Contact", type: "text", width: "min-w-[130px]" },
  { key: "phone", label: "Phone", type: "text", width: "min-w-[140px]" },
  { key: "email", label: "Email", type: "text", width: "min-w-[190px]" },
  { key: "websiteUrl", label: "Website", type: "text", width: "min-w-[150px]" },
  { key: "city", label: "City", type: "text", width: "min-w-[110px]" },
  { key: "state", label: "State", type: "text", width: "w-20" },
  { key: "vertical", label: "Vertical", type: "text", width: "min-w-[120px]" },
  { key: "painSignal", label: "Pain Signal", type: "text", width: "min-w-[170px]" },
  { key: "signalSource", label: "Signal Source", type: "text", width: "min-w-[140px]" },
  { key: "priority", label: "Priority", type: "select", width: "w-24", options: PROSPECT_PRIORITY_OPTIONS },
  { key: "prospectNotes", label: "Prospect Notes", type: "longtext", width: "min-w-[240px]" },
  { key: "touchCount", label: "Touch #", type: "number", width: "w-20" },
  { key: "firstTouch", label: "First Touch", type: "date", width: "w-36" },
  { key: "lastTouch", label: "Last Touch", type: "date", width: "w-36" },
  { key: "channel", label: "Channel", type: "select", width: "w-32", options: PROSPECT_CHANNEL_OPTIONS },
  { key: "outcome", label: "Outcome", type: "select", width: "min-w-[180px]", options: PROSPECT_OUTCOME_OPTIONS },
  { key: "objection", label: "Objection", type: "text", width: "min-w-[120px]" },
  { key: "stage", label: "Stage", type: "text", width: "min-w-[120px]" },
  { key: "nextStep", label: "Next Step", type: "text", width: "min-w-[130px]" },
  { key: "nextStepDate", label: "Next Step Date", type: "date", width: "w-36" },
  { key: "activityNotes", label: "Activity Notes", type: "longtext", width: "min-w-[240px]" },
];

const SEARCH_KEYS: EditableKey[] = [
  "businessName", "ownerContact", "phone", "email", "city", "state",
  "vertical", "prospectNotes", "activityNotes", "outcome", "nextStep",
];

function displayValue(row: ProspectRow, col: ColumnDef): string {
  const v = row[col.key];
  if (v === null || v === undefined) return "";
  return String(v);
}

interface RepOption {
  id: string;
  name: string;
  status: string;
}

interface OutreachTableClientProps {
  prospects: ProspectRow[];
  reps: RepOption[];
  isAdmin: boolean;
}

/** Rep filter values: "all" | "house" | a rep id */
const REP_FILTER_ALL = "all";
const REP_FILTER_HOUSE = "house";

export function OutreachTableClient({ prospects, reps, isAdmin }: OutreachTableClientProps) {
  const [rows, setRows] = useState<ProspectRow[]>(prospects);
  const [editing, setEditing] = useState<{ rowId: string; colKey: EditableKey } | null>(null);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [repFilter, setRepFilter] = useState(REP_FILTER_ALL);
  const repNameById = useMemo(
    () => new Map(reps.map((r) => [r.id, r.name])),
    [reps]
  );
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    rowId: string;
  } | null>(null);
  const skipBlurRef = useRef(false);
  const resizeRef = useRef<{
    rowId: string;
    startY: number;
    startHeight: number;
  } | null>(null);

  // Close the context menu on any click, scroll, or Escape
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  const filteredRows = useMemo(() => {
    let result = rows;
    if (repFilter === REP_FILTER_HOUSE) {
      result = result.filter((row) => !row.repId);
    } else if (repFilter !== REP_FILTER_ALL) {
      result = result.filter((row) => row.repId === repFilter);
    }
    const q = search.trim().toLowerCase();
    if (!q) return result;
    return result.filter((row) =>
      SEARCH_KEYS.some((key) => {
        const v = row[key];
        return v !== null && v !== undefined && String(v).toLowerCase().includes(q);
      })
    );
  }, [rows, search, repFilter]);

  function startEditing(row: ProspectRow, col: ColumnDef) {
    skipBlurRef.current = false;
    setEditing({ rowId: row.id, colKey: col.key });
    setDraft(displayValue(row, col));
  }

  function cancelEditing() {
    skipBlurRef.current = true;
    setEditing(null);
  }

  /** Normalize a draft string to the wire value for a column. */
  function normalize(col: ColumnDef, raw: string): string | number | null {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    if (col.type === "number") {
      const n = Number.parseInt(trimmed, 10);
      return Number.isFinite(n) ? n : null;
    }
    return trimmed;
  }

  async function commit(rowId: string, col: ColumnDef, raw: string) {
    const row = rows.find((r) => r.id === rowId);
    if (!row) return;
    const next = normalize(col, raw);
    const current = row[col.key] ?? null;
    if (next === current) return;

    const previous = row[col.key];
    setRows((rs) =>
      rs.map((r) => (r.id === rowId ? { ...r, [col.key]: next } : r))
    );

    try {
      const res = await fetch(`/api/prospects/${rowId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [col.key]: next }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
      const saved: ProspectRow = await res.json();
      setRows((rs) => rs.map((r) => (r.id === rowId ? saved : r)));
    } catch (error) {
      console.error("Failed to save cell:", error);
      setRows((rs) =>
        rs.map((r) => (r.id === rowId ? { ...r, [col.key]: previous } : r))
      );
      toast.error(`Couldn't save ${col.label}`);
    }
  }

  /** Commit the active cell, then move the editor by (dRow, dCol) — Excel-style. */
  function commitAndMove(rowId: string, col: ColumnDef, raw: string, dRow: number, dCol: number) {
    skipBlurRef.current = true;
    void commit(rowId, col, raw);

    const rowIdx = filteredRows.findIndex((r) => r.id === rowId);
    const colIdx = COLUMNS.findIndex((c) => c.key === col.key);
    const nextRowIdx = rowIdx + dRow;
    const nextColIdx = colIdx + dCol;

    if (
      rowIdx === -1 ||
      nextRowIdx < 0 || nextRowIdx >= filteredRows.length ||
      nextColIdx < 0 || nextColIdx >= COLUMNS.length
    ) {
      setEditing(null);
      return;
    }
    const nextRow = filteredRows[nextRowIdx];
    const nextCol = COLUMNS[nextColIdx];
    setEditing({ rowId: nextRow.id, colKey: nextCol.key });
    setDraft(displayValue(nextRow, nextCol));
    skipBlurRef.current = false;
  }

  function handleKeyDown(
    e: React.KeyboardEvent,
    rowId: string,
    col: ColumnDef
  ) {
    if (e.key === "Escape") {
      e.preventDefault();
      cancelEditing();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      commitAndMove(rowId, col, draft, 0, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === "Enter") {
      if (col.type === "longtext" && e.shiftKey) return; // newline
      e.preventDefault();
      commitAndMove(rowId, col, draft, 1, 0);
    }
  }

  function handleBlur(rowId: string, col: ColumnDef) {
    if (skipBlurRef.current) {
      skipBlurRef.current = false;
      return;
    }
    void commit(rowId, col, draft);
    setEditing(null);
  }

  async function addProspect() {
    try {
      // When a rep's sheet is filtered, new rows land on that sheet
      const repId =
        repFilter !== REP_FILTER_ALL && repFilter !== REP_FILTER_HOUSE
          ? repFilter
          : undefined;
      const res = await fetch("/api/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(repId ? { repId } : {}),
      });
      if (!res.ok) throw new Error(`Create failed (${res.status})`);
      const created: ProspectRow = await res.json();
      setRows((rs) => [...rs, created]);
      setSearch("");
      setEditing({ rowId: created.id, colKey: "businessName" });
      setDraft("");
    } catch (error) {
      console.error("Failed to add prospect:", error);
      toast.error("Couldn't add a new prospect");
    }
  }

  async function persistRowHeight(rowId: string, height: number | null) {
    try {
      const res = await fetch(`/api/prospects/${rowId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rowHeight: height }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
    } catch (error) {
      console.error("Failed to save row height:", error);
      toast.error("Couldn't save row height");
    }
  }

  /** Excel-style row resize: drag the bottom edge of the row-number gutter. */
  function startRowResize(e: React.PointerEvent, row: ProspectRow) {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = {
      rowId: row.id,
      startY: e.clientY,
      startHeight: row.rowHeight ?? DEFAULT_ROW_HEIGHT,
    };

    const onMove = (ev: PointerEvent) => {
      const st = resizeRef.current;
      if (!st) return;
      const next = Math.min(
        MAX_ROW_HEIGHT,
        Math.max(MIN_ROW_HEIGHT, Math.round(st.startHeight + ev.clientY - st.startY))
      );
      setRows((rs) =>
        rs.map((r) => (r.id === st.rowId ? { ...r, rowHeight: next } : r))
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const st = resizeRef.current;
      resizeRef.current = null;
      if (!st) return;
      // Read the final height from state and persist it
      setRows((rs) => {
        const r = rs.find((x) => x.id === st.rowId);
        if (r && (r.rowHeight ?? DEFAULT_ROW_HEIGHT) !== st.startHeight) {
          void persistRowHeight(st.rowId, r.rowHeight ?? null);
        }
        return rs;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function resetRowHeight(rowId: string) {
    setRows((rs) =>
      rs.map((r) => (r.id === rowId ? { ...r, rowHeight: null } : r))
    );
    void persistRowHeight(rowId, null);
  }

  async function deleteProspect(row: ProspectRow) {
    const label = row.businessName || "this prospect";
    if (!window.confirm(`Delete ${label}? This can't be undone.`)) return;

    const previous = rows;
    setRows((rs) => rs.filter((r) => r.id !== row.id));
    try {
      const res = await fetch(`/api/prospects/${row.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Delete failed (${res.status})`);
    } catch (error) {
      console.error("Failed to delete prospect:", error);
      setRows(previous);
      toast.error("Couldn't delete prospect");
    }
  }

  function renderEditor(row: ProspectRow, col: ColumnDef) {
    const common = {
      autoFocus: true,
      onBlur: () => handleBlur(row.id, col),
      onKeyDown: (e: React.KeyboardEvent) => handleKeyDown(e, row.id, col),
    };

    if (col.key === "repId") {
      return (
        <select
          {...common}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            skipBlurRef.current = true;
            void commit(row.id, col, e.target.value);
            setEditing(null);
          }}
          className="h-7 w-full rounded border border-blue-500 bg-surface px-1 text-xs text-gray-900 focus:outline-none"
        >
          <option value="">House list</option>
          {reps.map((rep) => (
            <option key={rep.id} value={rep.id}>
              {rep.name}
              {rep.status === "DISABLED" ? " (disabled)" : ""}
            </option>
          ))}
        </select>
      );
    }

    if (col.type === "select") {
      const options = [...(col.options ?? [])];
      if (draft && !options.includes(draft)) options.push(draft);
      return (
        <select
          {...common}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            skipBlurRef.current = true;
            void commit(row.id, col, e.target.value);
            setEditing(null);
          }}
          className="h-7 w-full rounded border border-blue-500 bg-surface px-1 text-xs text-gray-900 focus:outline-none"
        >
          <option value="">—</option>
          {options.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      );
    }

    if (col.type === "longtext") {
      return (
        <textarea
          {...common}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          className="w-full min-w-[220px] resize-y rounded border border-blue-500 bg-surface p-1 text-xs text-gray-900 focus:outline-none"
        />
      );
    }

    return (
      <input
        {...common}
        type={col.type === "date" ? "date" : col.type === "number" ? "number" : "text"}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="h-7 w-full rounded border border-blue-500 bg-surface px-1 text-xs text-gray-900 focus:outline-none [color-scheme:dark]"
      />
    );
  }

  function renderIdle(row: ProspectRow, col: ColumnDef) {
    const value = displayValue(row, col);

    if (col.key === "repId") {
      if (!value) return <span className="text-gray-300">—</span>;
      return (
        <span className="block truncate">
          {repNameById.get(value) ?? "Unknown rep"}
        </span>
      );
    }
    if (col.key === "status" && value) {
      return (
        <Badge variant="outline" className={cn("text-[10px]", PROSPECT_STATUS_BADGE[value] ?? "text-gray-500 border-gray-200")}>
          {value}
        </Badge>
      );
    }
    if (col.key === "priority" && value) {
      return (
        <Badge variant="outline" className={cn("text-[10px]", PROSPECT_PRIORITY_BADGE[value] ?? "text-gray-500 border-gray-200")}>
          {value}
        </Badge>
      );
    }
    if (!value) return <span className="text-gray-300">—</span>;

    // Custom row height: wrap and clip like a resized Excel row
    if (row.rowHeight != null) {
      return (
        <span
          className="block max-w-[280px] overflow-hidden whitespace-pre-wrap break-words"
          style={{ maxHeight: Math.max(row.rowHeight - 10, 14) }}
          title={value}
        >
          {value}
        </span>
      );
    }

    if (col.type === "longtext" || col.key === "painSignal") {
      return (
        <span className="block max-w-[280px] truncate" title={value}>
          {value}
        </span>
      );
    }
    return <span className="block truncate">{value}</span>;
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="relative w-72">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search prospects…"
              className="pl-8"
            />
          </div>
          {reps.length > 0 && (
            <select
              value={repFilter}
              onChange={(e) => setRepFilter(e.target.value)}
              className="h-9 rounded-md border border-gray-200 bg-surface px-2 text-sm text-gray-700 focus:outline-none"
              title="Filter by rep sheet"
            >
              <option value={REP_FILTER_ALL}>All sheets</option>
              <option value={REP_FILTER_HOUSE}>House list</option>
              {reps.map((rep) => (
                <option key={rep.id} value={rep.id}>
                  {rep.name}
                  {rep.status === "DISABLED" ? " (disabled)" : ""}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-400">
            {filteredRows.length} of {rows.length} prospect{rows.length !== 1 ? "s" : ""}
          </span>
          <Button size="sm" onClick={addProspect}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Prospect
          </Button>
        </div>
      </div>

      {/* Grid */}
      <div className="max-h-[calc(100vh-220px)] overflow-auto rounded-lg border border-gray-200">
        <table className="min-w-max border-collapse text-xs">
          <thead className="sticky top-0 z-10">
            <tr className="bg-gray-50">
              <th className="sticky left-0 z-20 border-b border-r border-gray-200 bg-gray-50 px-2 py-2 text-left font-semibold text-gray-500">#</th>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    "whitespace-nowrap border-b border-r border-gray-200 bg-gray-50 px-2 py-2 text-left font-semibold text-gray-500",
                    col.width
                  )}
                >
                  {col.label}
                </th>
              ))}
              {isAdmin && (
                <th className="border-b border-gray-200 bg-gray-50 px-2 py-2" />
              )}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row, idx) => (
              <tr
                key={row.id}
                className="group hover:bg-gray-50/60"
                style={{ height: row.rowHeight ?? undefined }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ x: e.clientX, y: e.clientY, rowId: row.id });
                }}
              >
                <td className="sticky left-0 z-10 select-none border-b border-r border-gray-200 bg-background px-2 py-1 text-right font-mono text-[10px] text-gray-400">
                  {idx + 1}
                  <div
                    onPointerDown={(e) => startRowResize(e, row)}
                    className="absolute inset-x-0 -bottom-1 h-2 cursor-row-resize touch-none"
                    title="Drag to resize row"
                  />
                </td>
                {COLUMNS.map((col) => {
                  const isEditing =
                    editing?.rowId === row.id && editing.colKey === col.key;
                  return (
                    <td
                      key={col.key}
                      onClick={() => !isEditing && startEditing(row, col)}
                      className={cn(
                        "cursor-text border-b border-r border-gray-200 px-2 py-1 align-top text-gray-700",
                        col.width,
                        isEditing && "bg-blue-50 p-0.5"
                      )}
                    >
                      {isEditing ? renderEditor(row, col) : renderIdle(row, col)}
                    </td>
                  );
                })}
                {isAdmin && (
                  <td className="border-b border-gray-200 px-1 py-1 text-center">
                    <button
                      onClick={() => deleteProspect(row)}
                      className="rounded p-1 text-gray-300 opacity-0 transition-opacity hover:text-red-600 group-hover:opacity-100"
                      title="Delete prospect"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {filteredRows.length === 0 && (
              <tr>
                <td
                  colSpan={COLUMNS.length + 2}
                  className="px-4 py-12 text-center text-sm text-gray-400"
                >
                  {rows.length === 0
                    ? "No prospects yet — add your first one."
                    : "No prospects match your search."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-gray-400">
        Click any cell to edit · Enter commits &amp; moves down · Tab moves right · Esc cancels · Right-click a row for actions · Drag a row number&apos;s bottom edge to resize · Changes save automatically
      </p>

      {/* Right-click context menu */}
      {contextMenu &&
        (() => {
          const row = rows.find((r) => r.id === contextMenu.rowId);
          if (!row) return null;
          return (
            <div
              className="fixed z-50 w-52 overflow-hidden rounded-md border border-gray-200 bg-white py-1 text-sm shadow-xl"
              style={{
                left: Math.min(contextMenu.x, window.innerWidth - 220),
                top: Math.min(contextMenu.y, window.innerHeight - 110),
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="border-b border-gray-100 px-3 py-1.5 text-xs font-medium text-gray-400 truncate">
                {row.businessName || "Untitled prospect"}
              </div>
              <button
                onClick={() => {
                  setContextMenu(null);
                  resetRowHeight(row.id);
                }}
                disabled={row.rowHeight == null}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-gray-700 hover:bg-gray-50 disabled:cursor-default disabled:text-gray-300 disabled:hover:bg-transparent"
              >
                <UnfoldVertical className="h-3.5 w-3.5" />
                Reset row height
              </button>
              {isAdmin && (
                <button
                  onClick={() => {
                    setContextMenu(null);
                    void deleteProspect(row);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete row
                </button>
              )}
            </div>
          );
        })()}
    </div>
  );
}

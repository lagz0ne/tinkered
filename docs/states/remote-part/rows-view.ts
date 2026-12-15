type Rows = { whole: string; key: boolean; top: string[]; first: string[]; cell: string[] };

export const title = "Rows held by readers of one project";

export const state = (v: Rows) => ({
  Project: v.whole,
  Key: v.key ? "C" : "off",
  Two: v.top.join(", ") || "off",
  One: v.first.join(", ") || "off",
  Cell: v.cell.join(", ") || "empty",
});

export const step = (action: string) => action;

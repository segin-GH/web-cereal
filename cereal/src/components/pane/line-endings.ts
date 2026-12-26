export const LINE_ENDINGS = {
  crlf: { label: "CR + LF", text: "\r\n" },
  lf: { label: "LF", text: "\n" },
  cr: { label: "CR", text: "\r" },
  none: { label: "None", text: "" },
} as const;

export type LineEnding = keyof typeof LINE_ENDINGS;

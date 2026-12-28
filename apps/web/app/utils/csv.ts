/** Builds and downloads a CSV file (Excel-compatible, UTF-8 with BOM). */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const escape = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection (but keep negative numbers numeric).
    if (typeof v === 'string' && (/^[=+@\t\r]/.test(s) || /^-(?!\d)/.test(s))) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\uFEFF' + rows.map((r) => r.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

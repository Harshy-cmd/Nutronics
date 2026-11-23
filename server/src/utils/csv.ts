/**
 * Escapes a cell value for CSV output and prevents CSV Formula Injection (CWE-1236).
 *
 * RFC 4180 escaping: internal double quotes are replaced with double-double quotes ("").
 * If the escaped text begins with '=', '+', '-', '@', '\t', or '\r',
 * it is prefixed with a single quote (') after escaping to neutralize formula execution
 * in spreadsheet applications (Excel, Google Sheets, LibreOffice).
 */
export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '').replaceAll('"', '""');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str}"`;
}

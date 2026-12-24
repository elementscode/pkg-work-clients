/**
 * Saves a text as a CSV file from the browser, as a click on a download
 * link does. The file starts with a byte order mark, by which a spreadsheet
 * reads the accents of a name.
 */
export function downloadCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");

  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The name of an exported file for a day: "companies-2026-12-24.csv". */
export function csvName(noun: string, today: Date = new Date()): string {
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${noun}-${today.getFullYear()}-${month}-${day}.csv`;
}

const escape = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

/** Prints a plain-text paper (an agreement, a report to an authority) in a window of its own, in the font of an official letter. */
export function printText(title: string, body: string) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.title = title;
  w.document.body.innerHTML = `<pre style="font: 14px/1.6 'Times New Roman', serif; white-space: pre-wrap; max-width: 760px; margin: 40px auto">${escape(body)}</pre>`;
  w.print();
}

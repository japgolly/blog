/**
 * Custom Shiki transformer that colours Scala Test State report code blocks.
 *
 * Opt in by adding the `test-state-report` meta token to a fenced code block, e.g.:
 *   ```txt test-state-report
 *   ```txt test-state-report file=playwright.report.txt
 *
 * Styling:
 * - Ticks (`✓`) are coloured bright green (\u001b[92m equivalent).
 * - Lines with crosses (`✘`) are coloured bright red (\u001b[91m equivalent).
 */
export const transformerTestStateReport = () => ({
  name: "test-state-report",
  line(node) {
    const tokens = this.options.meta?.__raw?.split(/\s+/);
    if (!tokens?.includes("test-state-report")) return;

    const text = extractText(node);

    if (/^\s*(?:✘|DomZipperException)/.test(text)) {
      this.addClassToHast(node, "report-fail");
      return;
    }

    const tickMatch = text.match(/^(\s*)(✓)([\s\S]*)$/);
    if (tickMatch) {
      const [, indent, tick, rest] = tickMatch;
      node.children = [
        ...(indent ? [{ type: "text", value: indent }] : []),
        {
          type: "element",
          tagName: "span",
          properties: { class: "report-pass" },
          children: [{ type: "text", value: tick }],
        },
        ...(rest ? [{ type: "text", value: rest }] : []),
      ];
    }
  },
});

function extractText(node) {
  if (node.type === "text") return node.value;
  if (Array.isArray(node.children)) return node.children.map(extractText).join("");
  return "";
}

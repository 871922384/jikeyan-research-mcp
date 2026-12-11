/**
 * Build an MCP CallToolResult that carries both a human-readable Markdown
 * summary and machine-readable structured JSON.
 * @param {unknown} data structured payload
 * @param {string} markdown Markdown summary
 */
export function formatToolResult(data, markdown) {
  return {
    content: [
      { type: 'text', text: markdown },
      { type: 'text', text: JSON.stringify(data, null, 2) }
    ],
    structuredContent: data
  };
}

export function formatToolError(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: `Error: ${message}` }]
  };
}

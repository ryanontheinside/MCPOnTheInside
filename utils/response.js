export function createErrorResponse(message) {
  return {
    content: [
      {
        type: "text",
        text: message,
      }
    ],
    isError: true,
  };
}

export function createTextResponse(text) {
  return {
    content: [
      {
        type: "text",
        text,
      }
    ]
  };
}


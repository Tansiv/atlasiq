const originalFetch = globalThis.fetch;
let generationAttempts = 0;

globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.hostname !== "generativelanguage.googleapis.com") {
    return originalFetch(input, init);
  }

  if (url.pathname.endsWith(":embedContent")) {
    return Response.json({ embedding: { values: [1, 0, 0, 0, 0, 0, 0, 0] } });
  }

  if (url.pathname.endsWith(":generateContent")) {
    generationAttempts++;
    if (generationAttempts === 1) return new Response("retry", { status: 503 });

    const request = JSON.parse(init.body);
    const roleGuidance = request.systemInstruction?.parts?.map((part) => part.text ?? "").join(" ") ?? "";
    if (!roleGuidance.includes("workspace Admin")) {
      return Response.json({ error: "Missing session-role guidance." }, { status: 400 });
    }
    const context = JSON.parse(request.contents[0].parts[1].text.slice(7, -8)).knowledge_context[0];
    return Response.json({
      candidates: [{ finishReason: "STOP",
        content: {
          parts: [{
            text: JSON.stringify({ answer: `Grounded in ${context.title}: ${context.text}. generation attempt ${generationAttempts}.` }),
          }],
        },
      }],
    });
  }

  return new Response("Unexpected mocked Gemini endpoint.", { status: 404 });
};

import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  dispatchActionRequest,
  resolveActionsConfig,
  type ActionsRuntimeConfig,
} from "./handlers.js";

// ============================================================================
// Solana Actions & Blinks v2.2 HTTP Server (Node / Bun compatible)
// ============================================================================

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createActionsServer(
  config: ActionsRuntimeConfig = resolveActionsConfig(),
): Server {
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? "GET";
    const url = req.url ?? "/";
    const bodyText =
      method === "POST" || method === "PUT" ? await readBody(req) : undefined;
    const result = await dispatchActionRequest({
      method,
      url,
      bodyText,
      config,
    });

    res.writeHead(result.status, result.headers);
    res.end(result.body);
  });
}

export * from "./handlers.js";

const isDirectMain =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("server.ts") || process.argv[1].endsWith("server.js"));

if (isDirectMain) {
  const port = Number(process.env.ACTIONS_PORT ?? process.env.PORT ?? "3001");
  const host = process.env.ACTIONS_HOST ?? "127.0.0.1";
  const config = resolveActionsConfig();
  const server = createActionsServer(config);
  server.listen(port, host, () => {
    console.log(
      JSON.stringify({
        event: "actions_server_listening",
        contributor: "ANON",
        url: `http://${host}:${port}`,
        actionsJson: `http://${host}:${port}/actions.json`,
        endpoints: [
          "/api/actions/deposit",
          "/api/actions/short",
          "/api/actions/long",
          "/api/actions/hedge",
        ],
      }),
    );
  });
}

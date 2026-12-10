import { createAppServer } from "./app.js";
import { shutdownEngine } from "./engine.js";

const { server, io } = createAppServer();
const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`API + realtime server listening on http://localhost:${PORT}`);
});

function gracefulShutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  shutdownEngine();
  io.close(() => {
    server.close(() => {
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

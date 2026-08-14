import { join, normalize } from "path";
import { buildApp } from "./scripts/build-app.ts";
import { ProjectService } from "./services/project-service.ts";

const root = import.meta.dir;
const port = Number(process.env.PORT || 8080);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".md": "text/markdown", ".svg": "image/svg+xml" };
const projectService = new ProjectService();

export function routeProjectRequest(request, projects = projectService) {
  const url = new URL(request.url);
  if (url.pathname === "/api/projects") return projects.handle(request);
  const projectRoute = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (!projectRoute) return null;
  try {
    return projects.handle(request, decodeURIComponent(projectRoute[1]));
  } catch {
    return new Response("Invalid project id.", { status: 400 });
  }
}

export function startServer(serverPort = port, projects = projectService) {
  return Bun.serve({
    port: serverPort,
    async fetch(request) {
      const url = new URL(request.url);
      const projectResponse = routeProjectRequest(request, projects);
      if (projectResponse) return projectResponse;
      const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const path = normalize(join(root, requested));
      if (!path.startsWith(root)) return new Response("Not found", { status: 404 });
      const file = Bun.file(path);
      if (!await file.exists()) return new Response("Not found", { status: 404 });
      const extension = path.slice(path.lastIndexOf("."));
      return new Response(file, { headers: { "content-type": mime[extension] || "application/octet-stream" } });
    }
  });
}

if (import.meta.main) {
  await buildApp();
  const server = startServer();
  console.log(`AsasBits Studio running at http://localhost:${server.port}`);
}

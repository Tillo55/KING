/**
 * Simple static file server for Render / local preview.
 * Serves index.html, css/, js/, assets/ — no npm dependencies.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

function send(res, status, body, type) {
  res.writeHead(status, {
    "Content-Type": type || "text/plain; charset=utf-8",
    "Cache-Control": status === 200 ? "public, max-age=60" : "no-store",
  });
  res.end(body);
}

function safeJoin(root, urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const cleaned = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const full = path.join(root, cleaned);
  if (!full.startsWith(root)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  let urlPath = req.url || "/";
  if (urlPath === "/") urlPath = "/index.html";

  const filePath = safeJoin(ROOT, urlPath);
  if (!filePath) {
    send(res, 403, "Forbidden");
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // fallback to index.html for unknown routes
      const indexPath = path.join(ROOT, "index.html");
      fs.readFile(indexPath, (err2, data) => {
        if (err2) {
          send(res, 404, "Not found");
          return;
        }
        send(res, 200, data, MIME[".html"]);
      });
      return;
    }

    fs.readFile(filePath, (err2, data) => {
      if (err2) {
        send(res, 500, "Server error");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      send(res, 200, data, MIME[ext] || "application/octet-stream");
    });
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Magazin online: http://0.0.0.0:${PORT}`);
});

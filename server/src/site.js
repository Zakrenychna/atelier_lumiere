import express from "express";
import { fileURLToPath } from "node:url";
import { app } from "./app.js";

// A single-origin entry point for local use and hosts without a separate static server.
export const site = express();
site.disable("x-powered-by");
const root = fileURLToPath(new URL("../../", import.meta.url));
site.use((req, res, next) => {
  res.set("Referrer-Policy", "no-referrer");
  next();
});
for (const folder of ["assets", "css", "js", "artworks"]) {
  site.use(
    "/" + folder,
    express.static(root + folder, { index: false, redirect: false }),
  );
}
site.get(["/", "/index.html", "/account.html", "/admin.html"], (req, res) =>
  res.sendFile(req.path === "/" ? "index.html" : req.path.slice(1), { root }),
);
site.use(app);

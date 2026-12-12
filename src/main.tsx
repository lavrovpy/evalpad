import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// The shared styles load first, so a screen's own CSS file comes after them and can refine them.
import "./styles/app.css";
import { App } from "./app/App";

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

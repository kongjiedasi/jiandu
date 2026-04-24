import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

window.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  
  // F12、F5、F7
  if (["f12", "f5", "f7"].includes(key)) {
    e.preventDefault();
    return;
  }

  // Ctrl+R / Cmd+R（刷新）
  if ((e.ctrlKey || e.metaKey) && key === "r") {
    e.preventDefault();
    return;
  }

  // Ctrl+Shift+R / Cmd+Shift+R（强制刷新）
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === "r") {
    e.preventDefault();
    return;
  }
  
  // Ctrl+Shift+I / Cmd+Option+I（开发者工具）
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === "i") {
    e.preventDefault();
    return;
  }
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import { createRoot } from "react-dom/client";
import "./styles/global.css";
import App from "./App.jsx";

const root = createRoot(document.getElementById("root"));
root.render(<App />);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

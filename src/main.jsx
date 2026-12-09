import { createRoot } from "react-dom/client";
import "./styles/global.css";
import App from "./App.jsx";
import { reloadOnce } from "./lib/lazyPage.js";

// Aba aberta com versão antiga após um deploy: o arquivo pedido não existe mais
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnce()) event.preventDefault();
});

const root = createRoot(document.getElementById("root"));
root.render(<App />);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

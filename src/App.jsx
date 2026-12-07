import { BrowserRouter, Routes, Route } from "react-router-dom";
import PortalApp from "./features/portal/PortalApp.jsx";

/**
 * Rotas reais (SPA). O rewrite do vercel.json já aponta tudo para index.html.
 * PortalApp decide a tela com base no pathname e no papel do usuário.
 */
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="*" element={<PortalApp />} />
      </Routes>
    </BrowserRouter>
  );
}

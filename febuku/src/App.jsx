import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Login from "./pages/LoginPage";
import Register from "./pages/RegisterPage";

import LandingPageAdmin from "./pages/LandingPageAdmin";
import LandingPageUser from "./pages/LandingPageUser";
import KonfirmasiPermintaan from "./components/KonfirmasiPermintaan";
import Riwayat from "./components/Riwayat";
import RequireAuth from "./components/RequireAuth";

function App() {
  return (
    <Router>
      <Routes>
        {/* Publik */}
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        {/* Khusus ADMIN */}
        <Route
          path="/admin/dashboard"
          element={
            <RequireAuth role="ADMIN">
              <LandingPageAdmin />
            </RequireAuth>
          }
        />
        <Route
          path="/konfirmasi"
          element={
            <RequireAuth role="ADMIN">
              <KonfirmasiPermintaan />
            </RequireAuth>
          }
        />

        {/* Khusus USER */}
        <Route
          path="/user/home"
          element={
            <RequireAuth role="USER">
              <LandingPageUser />
            </RequireAuth>
          }
        />

        {/* Semua yang login */}
        <Route
          path="/riwayat"
          element={
            <RequireAuth>
              <Riwayat />
            </RequireAuth>
          }
        />
      </Routes>
    </Router>
  );
}

export default App;

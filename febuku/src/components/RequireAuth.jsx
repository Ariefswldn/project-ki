import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { clearLocalSession, getMe } from "../lib/api";
import LoadingSpinner from "./LoadingSpinner";

/**
 * Route guard. Status login & role dicek ke backend (GET /user/me),
 * bukan ke localStorage yang bisa diubah pengguna. Backend tetap
 * menjadi penjaga utama; ini hanya mencegah halaman yang salah tampil.
 *
 * role: "ADMIN" | "USER" | undefined (undefined = cukup login)
 */
function RequireAuth({ role, children }) {
  const [state, setState] = useState({ loading: true, user: null });

  useEffect(() => {
    let active = true;
    getMe()
      .then((user) => active && setState({ loading: false, user }))
      .catch(() => active && setState({ loading: false, user: null }));
    return () => {
      active = false;
    };
  }, []);

  if (state.loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  if (!state.user) {
    clearLocalSession();
    return <Navigate to="/login?expired=1" replace />;
  }

  if (role && state.user.role !== role) {
    return (
      <Navigate
        to={state.user.role === "ADMIN" ? "/admin/dashboard" : "/user/home"}
        replace
      />
    );
  }

  return children;
}

export default RequireAuth;

import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../store/useAuthStore";

export default function ProtectedRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const authInitialized = useAuthStore((s) => s.authInitialized);
  const location = useLocation();
  if (!authInitialized) return null;
  // `from` brings the visitor back here after signing in (Login, Signup, PublicRoute read it).
  return isAuthenticated ? (
    <Outlet />
  ) : (
    <Navigate
      to="/register/"
      replace
      state={{ from: `${location.pathname}${location.search}` }}
    />
  );
}

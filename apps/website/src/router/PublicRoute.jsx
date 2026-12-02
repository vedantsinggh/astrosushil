import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../store/useAuthStore";

export default function PublicRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const authInitialized = useAuthStore((s) => s.authInitialized);
  const location = useLocation();
  if (!authInitialized) return null;
  // Once signed in, continue to the page that sent the visitor here (see ProtectedRoute).
  return isAuthenticated ? (
    <Navigate to={location.state?.from || "/"} replace />
  ) : (
    <Outlet />
  );
}
